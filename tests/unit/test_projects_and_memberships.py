import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.core.exceptions.membership import (
    InvalidMembershipData,
    MemberNotFound,
    ProjectAccessDenied,
)
from app.core.exceptions.projects import (
    InvalidProjectData,
    ProjectArchived,
    ProjectExists,
    ProjectNotArchived,
)
from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.db.task_activity_log import ActivityAction, TaskActivityLog
from app.db.tasks import TaskStatus
from app.main import app
from app.schemas.project import ProjectRead
from app.services import membership_services, project_services


def result(value=None, rows=()):
    response = MagicMock()
    response.scalar_one_or_none.return_value = value
    response.scalar_one.return_value = value
    response.all.return_value = rows
    response.scalars.return_value.all.return_value = rows
    return response


def fake_project(**overrides):
    fields = {
        "id": 1,
        "name": "Project",
        "description": "Desc",
        "created_at": datetime(2026, 1, 1, tzinfo=timezone.utc),
        "updated_at": datetime(2026, 1, 1, tzinfo=timezone.utc),
        "archived_at": None,
    }
    return SimpleNamespace(**(fields | overrides))


@pytest.fixture
def client_session():
    session = MagicMock(spec=AsyncSession)
    session.get.return_value = fake_project()
    previous = app.dependency_overrides.copy()
    app.dependency_overrides[get_async_session] = lambda: session
    app.dependency_overrides[current_user] = lambda: SimpleNamespace(id=7)
    try:
        with TestClient(app) as client:
            yield client, session
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


@pytest.mark.parametrize("name", ["", "   ", "x" * 256, None])
def test_create_project_validates_name_in_service(name):
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidProjectData):
        asyncio.run(
            project_services.create_project(
                session, name=name, description="", creator_id=7
            )
        )
    session.add.assert_not_called()
    session.flush.assert_not_awaited()


def test_update_project_validates_payload_before_query():
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidProjectData):
        asyncio.run(
            project_services.update_project(
                session, project_id=1, updates={"name": "   "}
            )
        )
    session.execute.assert_not_awaited()


def test_archive_and_restore_project_state_and_locks():
    project = fake_project()
    session = MagicMock(spec=AsyncSession)
    session.execute.return_value = result(project)

    archived = asyncio.run(project_services.archive_project(session, project_id=1))
    assert isinstance(archived.archived_at, datetime)
    assert archived.archived_at.tzinfo == timezone.utc
    assert "FOR UPDATE" in str(session.execute.call_args.args[0].compile(
        dialect=__import__("sqlalchemy.dialects.postgresql", fromlist=["dialect"]).dialect()
    ))

    with pytest.raises(ProjectArchived):
        asyncio.run(project_services.archive_project(session, project_id=1))

    restored = asyncio.run(project_services.restore_project(session, project_id=1))
    assert restored.archived_at is None

    with pytest.raises(ProjectNotArchived):
        asyncio.run(project_services.restore_project(session, project_id=1))


def test_project_read_normalizes_naive_timestamps_to_aware_utc():
    read = ProjectRead.model_validate(
        fake_project(
            created_at=datetime(2026, 1, 1, 8, 30),
            updated_at=datetime(2026, 1, 2, 9, 45),
            archived_at=datetime(2026, 1, 3, 10, 0),
        )
    )
    assert read.created_at.tzinfo == timezone.utc
    assert read.updated_at.tzinfo == timezone.utc
    assert read.archived_at.tzinfo == timezone.utc


def test_list_projects_filters_archived_and_orders_deterministically():
    session = MagicMock(spec=AsyncSession)
    session.execute.side_effect = [result(1), result(rows=[fake_project()])]

    page = asyncio.run(
        project_services.list_projects(
            session, user_id=7, archived=False, limit=10, offset=5
        )
    )
    assert (page.total, page.limit, page.offset) == (1, 10, 5)
    query = str(session.execute.call_args.args[0])
    assert "projects.archived_at IS NULL" in query
    assert "projects.created_at DESC, projects.id DESC" in query


def test_archived_project_is_readable_but_blocks_all_writes(client_session):
    client, session = client_session
    archived = fake_project(archived_at=datetime(2026, 2, 1, tzinfo=timezone.utc))
    session.get.return_value = archived

    # Reads succeed on archived project
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(archived),
    ]
    assert client.get("/projects/1").status_code == 200

    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(archived),
        result(0),
        result(rows=[]),
    ]
    assert client.get("/projects/1/members").status_code == 200

    # Writes are rejected with 409
    for method, path, payload in [
        ("patch", "/projects/1", {"name": "New"}),
        ("post", "/projects/1/archive", None),
        ("post", "/projects/1/members", {"email": "a@example.com", "role": "team_member"}),
        ("patch", "/projects/1/members/8", {"role": "manager"}),
        ("delete", "/projects/1/members/8", None),
    ]:
        session.execute.side_effect = None
        session.execute.return_value = result(
            SimpleNamespace(role=UserRole.MANAGER)
        )
        response = client.request(method, path, json=payload)
        assert response.status_code == 409
        assert response.json()["code"] == "project_archived"

    # Restore succeeds for any member
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(archived),
    ]
    restore_resp = client.post("/projects/1/restore")
    assert restore_resp.status_code == 200
    assert restore_resp.json()["archived_at"] is None


def test_project_global_unique_name_applies_across_all_projects():
    session = MagicMock(spec=AsyncSession)
    err = Exception("dup")
    err.constraint_name = "projects_name_key"
    session.flush.side_effect = IntegrityError("stmt", {}, err)
    with pytest.raises(ProjectExists):
        asyncio.run(
            project_services.create_project(
                session, name="Unique", description="", creator_id=7
            )
        )


def test_update_member_role_and_missing_member():
    membership = SimpleNamespace(id=1, project_id=1, user_id=8, role=UserRole.TEAM_MEMBER)
    session = MagicMock(spec=AsyncSession)
    session.execute.side_effect = [
        result(fake_project()),
        result(membership),
    ]
    updated = asyncio.run(
        membership_services.update_member_role(
            session, project_id=1, user_id=8, role=UserRole.MANAGER
        )
    )
    assert updated.role == UserRole.MANAGER
    session.flush.assert_awaited_once()

    session.execute.side_effect = [result(fake_project()), result(None)]
    with pytest.raises(MemberNotFound):
        asyncio.run(
            membership_services.update_member_role(
                session, project_id=1, user_id=99, role=UserRole.MANAGER
            )
        )


def test_remove_member_requires_membership_and_unassigns_outstanding_tasks_only():
    session = MagicMock(spec=AsyncSession)
    session.execute.side_effect = [result(None)]
    with pytest.raises(ProjectAccessDenied):
        asyncio.run(
            membership_services.remove_member(
                session, project_id=1, user_id=8, actor_id=99
            )
        )

    target_membership = SimpleNamespace(id=2, project_id=1, user_id=8, role=UserRole.TEAM_MEMBER)
    t1 = SimpleNamespace(id=10, assignee_id=8)
    t2 = SimpleNamespace(id=12, assignee_id=8)
    session.get.return_value = fake_project()
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(fake_project()),
        result(target_membership),
        result(rows=[t1, t2]),
    ]
    asyncio.run(
        membership_services.remove_member(
            session, project_id=1, user_id=8, actor_id=7
        )
    )
    assert t1.assignee_id is None
    assert t2.assignee_id is None
    added = [call.args[0] for call in session.add.call_args_list]
    assert len(added) == 2
    assert all(isinstance(log, TaskActivityLog) for log in added)
    assert [(log.task_id, log.actor_id, log.action, log.changes) for log in added] == [
        (10, 7, ActivityAction.ASSIGNED, {"assignee_id": {"old": 8, "new": None}}),
        (12, 7, ActivityAction.ASSIGNED, {"assignee_id": {"old": 8, "new": None}}),
    ]
    session.delete.assert_awaited_once_with(target_membership)
    session.flush.assert_awaited_once()


def test_project_and_membership_lifecycle_against_sqlite():
    """Verify real SQLite queries for archive/restore, role update, and member removal."""
    from sqlalchemy import create_engine, select
    from sqlalchemy.dialects.postgresql import JSONB
    from sqlalchemy.ext.compiler import compiles
    from sqlalchemy.orm import Session

    from app.db.base import Base
    from app.db.project import Project
    from app.db.roles import ProjectMembership
    from app.db.sprints import Sprint
    from app.db.task_activity_log import TaskActivityLog
    from app.db.tasks import Task
    from app.db.users import User

    @compiles(JSONB, "sqlite")
    def _compile_jsonb_sqlite(_type, _compiler, **_kw):
        return "JSON"

    engine = create_engine("sqlite://")
    Base.metadata.create_all(
        engine,
        tables=[
            User.__table__,
            Project.__table__,
            ProjectMembership.__table__,
            Sprint.__table__,
            Task.__table__,
            TaskActivityLog.__table__,
        ],
    )

    class AsyncAdapter:
        def __init__(self, session):
            self.session = session

        def add(self, value):
            self.session.add(value)

        def begin_nested(self):
            return _SyncNested(self.session)

        async def get(self, model, key):
            return self.session.get(model, key)

        async def execute(self, query):
            return self.session.execute(query)

        async def delete(self, obj):
            self.session.delete(obj)

        async def flush(self):
            self.session.flush()

        async def refresh(self, value):
            self.session.refresh(value)

    class _SyncNested:
        def __init__(self, session):
            self.session = session

        async def __aenter__(self):
            self.tx = self.session.begin_nested()
            return self.tx

        async def __aexit__(self, exc_type, exc, tb):
            if exc_type is not None:
                self.tx.rollback()
            else:
                self.tx.commit()

    async def exercise(session, sync_session):
        p1 = await project_services.create_project(
            session, name="  Alpha  ", description="First", creator_id=1
        )
        p2 = await project_services.create_project(
            session, name="Beta", description="Second", creator_id=1
        )
        assert p1.name == "Alpha"

        await membership_services.add_member(
            session,
            project_id=p1.id,
            email="BOB@EXAMPLE.COM",
            role=UserRole.TEAM_MEMBER,
            actor_id=1,
        )
        members_page = await membership_services.list_members(
            session, project_id=p1.id, actor_id=2
        )
        assert [m.user_id for m in members_page.items] == [1, 2]
        assert members_page.total == 2

        updated_member = await membership_services.update_member_role(
            session, project_id=p1.id, user_id=2, role=UserRole.MANAGER, actor_id=1
        )
        assert updated_member.role == UserRole.MANAGER

        # Create outstanding, DONE, CANCELLED, and soft-deleted tasks for user 2
        sync_session.add_all(
            [
                Task(
                    id=101,
                    project_id=p1.id,
                    created_by=1,
                    assignee_id=2,
                    title="Todo",
                    status=TaskStatus.TODO,
                ),
                Task(
                    id=102,
                    project_id=p1.id,
                    created_by=1,
                    assignee_id=2,
                    title="InProg",
                    status=TaskStatus.IN_PROGRESS,
                ),
                Task(
                    id=103,
                    project_id=p1.id,
                    created_by=1,
                    assignee_id=2,
                    title="Done",
                    status=TaskStatus.DONE,
                    completed_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
                ),
                Task(
                    id=104,
                    project_id=p1.id,
                    created_by=1,
                    assignee_id=2,
                    title="Cancelled",
                    status=TaskStatus.CANCELLED,
                ),
                Task(
                    id=105,
                    project_id=p1.id,
                    created_by=1,
                    assignee_id=2,
                    title="Deleted",
                    status=TaskStatus.TODO,
                    deleted_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
                ),
            ]
        )
        sync_session.flush()

        # Any member can remove another member; outstanding tasks get unassigned + logged
        await membership_services.remove_member(
            session, project_id=p1.id, user_id=2, actor_id=1
        )
        tasks = {
            t.id: t
            for t in sync_session.execute(select(Task).order_by(Task.id.asc()))
            .scalars()
            .all()
        }
        assert tasks[101].assignee_id is None
        assert tasks[102].assignee_id is None
        assert tasks[103].assignee_id == 2
        assert tasks[104].assignee_id == 2
        assert tasks[105].assignee_id == 2

        logs = (
            sync_session.execute(
                select(TaskActivityLog).order_by(TaskActivityLog.task_id.asc())
            )
            .scalars()
            .all()
        )
        assert [(l.task_id, l.actor_id, l.action, l.changes) for l in logs] == [
            (101, 1, ActivityAction.ASSIGNED, {"assignee_id": {"old": 2, "new": None}}),
            (102, 1, ActivityAction.ASSIGNED, {"assignee_id": {"old": 2, "new": None}}),
        ]

        # Archive p1 and filter projects
        await project_services.archive_project(session, project_id=p1.id, actor_id=1)
        archived_list = await project_services.list_projects(
            session, user_id=1, archived=True
        )
        active_list = await project_services.list_projects(
            session, user_id=1, archived=False
        )
        assert [p.id for p in archived_list.items] == [p1.id]
        assert [p.id for p in active_list.items] == [p2.id]

        # Restore p1
        await project_services.restore_project(session, project_id=p1.id, actor_id=1)
        active_after = await project_services.list_projects(
            session, user_id=1, archived=False
        )
        assert sorted(p.id for p in active_after.items) == sorted([p1.id, p2.id])

    try:
        with Session(engine) as sync_session:
            sync_session.add_all(
                [
                    User(
                        id=1,
                        email="alice@example.com",
                        name="Alice",
                        hashed_password="x",
                    ),
                    User(
                        id=2,
                        email="bob@example.com",
                        name="Bob",
                        hashed_password="x",
                    ),
                ]
            )
            sync_session.flush()
            asyncio.run(exercise(AsyncAdapter(sync_session), sync_session))
    finally:
        engine.dispose()


def test_membership_routes_and_invalid_pagination(client_session):
    client, session = client_session
    session.execute.return_value = result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
    assert client.patch("/projects/1/members/8", json={"role": "invalid"}).status_code == 422
    assert client.patch("/projects/1/members/8", json={"role": "manager", "extra": 1}).status_code == 422

    with pytest.raises(InvalidMembershipData):
        asyncio.run(membership_services.list_members(session, project_id=1, limit=0))
    with pytest.raises(InvalidProjectData):
        asyncio.run(project_services.list_projects(session, user_id=1, offset=-1))
