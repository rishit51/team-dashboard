import ast
import asyncio
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(_type, compiler, **_kw):
    return "JSON"


from app.config.auth.users import current_user
from app.core.exceptions.sprints import SprintNameEmpty, SprintNotFound
from app.core.exceptions.tasks import InvalidTaskData, TaskNotFound
from app.core.generic_enums import SortOrder
from app.db.base import Base
from app.db.db_connection import get_async_session
from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole
from app.db.sprints import Sprint
from app.db.task_activity_log import ActivityAction, TaskActivityLog
from app.db.tasks import Task, TaskPriority, TaskStatus
from app.db.users import User
from app.main import app
from app.schemas.tasks import TaskOrderBy, TaskUpdate
from app.services import (
    sprint_services,
    task_activity_log_services,
    task_services,
)
from app.services.sprint_services import InvalidSprintData, SprintOrderBy


class AsyncAdapter:
    def __init__(self, session: Session):
        self.session = session

    def add(self, value):
        self.session.add(value)

    async def get(self, model, ident):
        return self.session.get(model, ident)

    async def execute(self, query):
        return self.session.execute(query)

    async def delete(self, value):
        self.session.delete(value)

    async def flush(self):
        self.session.flush()

    async def refresh(self, value):
        self.session.refresh(value)


@contextmanager
def sqlite_async_session():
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
                    Project(id=1, name="Project One", description=""),
                    Project(id=2, name="Project Two", description=""),
                ]
            )
            sync_session.flush()
            sync_session.add_all(
                [
                    ProjectMembership(
                        user_id=1, project_id=1, role=UserRole.TEAM_MEMBER
                    ),
                    ProjectMembership(
                        user_id=2, project_id=1, role=UserRole.TEAM_MEMBER
                    ),
                ]
            )
            sync_session.flush()
            yield AsyncAdapter(sync_session), sync_session
    finally:
        engine.dispose()


def test_task_trash_restore_and_activity_including_deleted():
    with sqlite_async_session() as (session, _):

        async def exercise():
            task = await task_services.create_task(
                session, project_id=1, created_by=1, title="Trashable task"
            )
            await task_services.soft_delete_task(
                session, task_id=task.id, project_id=1, actor_id=2
            )

            with pytest.raises(TaskNotFound):
                await task_services.get_task(session, task_id=task.id, project_id=1)

            with pytest.raises(TaskNotFound):
                await task_services.update_task(
                    session, task_id=task.id, project_id=1, actor_id=2, updates=TaskUpdate(title="Nope")
                )

            active_page = await task_services.list_tasks(session, project_id=1)
            assert active_page.total == 0
            assert active_page.items == []

            trash_page = await task_services.list_trashed_tasks(session, project_id=1)
            assert trash_page.total == 1
            assert trash_page.items[0].id == task.id
            assert trash_page.items[0].deleted_at is not None

            # Activity remains accessible for deleted tasks
            deleted_activity = await task_activity_log_services.list_tasks_activity(
                session, project_id=1, task_id=task.id
            )
            assert deleted_activity.total == 2
            assert [e.action for e in deleted_activity.items] == [
                ActivityAction.DELETED,
                ActivityAction.CREATED,
            ]
            assert [e.actor_name for e in deleted_activity.items] == ["Bob", "Alice"]

            # Wrong project still raises TaskNotFound
            with pytest.raises(TaskNotFound):
                await task_activity_log_services.list_tasks_activity(
                    session, project_id=2, task_id=task.id
                )

            restored = await task_services.restore_task(
                session, task_id=task.id, project_id=1, actor_id=1
            )
            assert restored.deleted_at is None

            # Restoring an active task is a no-op without extra activity
            await task_services.restore_task(
                session, task_id=task.id, project_id=1, actor_id=2
            )

            after_restore = await task_activity_log_services.list_tasks_activity(
                session, project_id=1, task_id=task.id
            )
            assert after_restore.total == 3
            assert after_restore.items[0].action == ActivityAction.MODIFIED
            assert after_restore.items[0].actor_name == "Alice"
            assert after_restore.items[0].changes["deleted_at"]["new"] is None

        asyncio.run(exercise())


def test_hard_delete_sprint_moves_all_tasks_to_backlog_with_actor_activity():
    with sqlite_async_session() as (session, sync_session):

        async def exercise():
            s1 = await sprint_services.create_sprint(
                session, project_id=1, name="Sprint 1"
            )
            s2 = await sprint_services.create_sprint(
                session, project_id=1, name="Sprint 2"
            )
            active_in_s1 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="Active in S1",
                sprint_id=s1.id,
            )
            deleted_in_s1 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="Deleted in S1",
                sprint_id=s1.id,
            )
            await task_services.soft_delete_task(
                session, task_id=deleted_in_s1.id, project_id=1, actor_id=1
            )
            in_s2 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="Active in S2",
                sprint_id=s2.id,
            )

            await sprint_services.delete_sprint(
                session, project_id=1, sprint_id=s1.id, actor_id=2
            )

            # Sprint is hard deleted
            with pytest.raises(SprintNotFound):
                await sprint_services.get_sprint(
                    session, project_id=1, sprint_id=s1.id
                )

            # Both active and soft-deleted tasks moved to backlog
            sync_session.expire_all()
            refreshed_active = sync_session.get(Task, active_in_s1.id)
            refreshed_deleted = sync_session.get(Task, deleted_in_s1.id)
            refreshed_s2 = sync_session.get(Task, in_s2.id)
            assert refreshed_active.sprint_id is None
            assert refreshed_deleted.sprint_id is None
            assert refreshed_s2.sprint_id == s2.id

            # Actor-attributed activity recorded on BOTH tasks in S1
            for tid in (active_in_s1.id, deleted_in_s1.id):
                logs = await task_activity_log_services.list_tasks_activity(
                    session, project_id=1, task_id=tid
                )
                latest = logs.items[0]
                assert latest.action == ActivityAction.MODIFIED
                assert latest.actor_name == "Bob"
                assert latest.changes == {"sprint_id": {"old": s1.id, "new": None}}

            # Untouched task in S2 has only CREATED
            s2_logs = await task_activity_log_services.list_tasks_activity(
                session, project_id=1, task_id=in_s2.id
            )
            assert s2_logs.total == 1

        asyncio.run(exercise())


def test_task_filters_search_assignee_backlog_overdue_and_pagination():
    with sqlite_async_session() as (session, _):

        async def exercise():
            today = datetime.now(timezone.utc).date()
            yesterday = today - timedelta(days=1)
            tomorrow = today + timedelta(days=1)

            sprint = await sprint_services.create_sprint(
                session, project_id=1, name="Alpha"
            )

            t1 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="Fix 100% crash",
                description="Urgent bug in parser",
                priority=TaskPriority.CRITICAL,
                due_date=yesterday,
            )
            await task_services.assign_task(
                session, task_id=t1.id, project_id=1, actor_id=1, assignee_id=2
            )

            t2 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="Completed overdue",
                sprint_id=sprint.id,
                due_date=yesterday,
            )
            await task_services.update_task(
                session,
                task_id=t2.id,
                project_id=1,
                actor_id=1,
                updates=TaskUpdate(status=TaskStatus.DONE),
            )

            t3 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="Cancelled overdue",
                due_date=yesterday,
            )
            await task_services.update_task(
                session,
                task_id=t3.id,
                project_id=1,
                actor_id=1,
                updates=TaskUpdate(status=TaskStatus.CANCELLED),
            )

            t4 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="Future sprint task",
                description="Look at 100_percent detail",
                sprint_id=sprint.id,
                due_date=tomorrow,
            )
            await task_services.assign_task(
                session, task_id=t4.id, project_id=1, actor_id=1, assignee_id=1
            )

            t5 = await task_services.create_task(
                session,
                project_id=1,
                created_by=1,
                title="No due date task",
                due_date=None,
            )

            # Search escapes % and _ wildcards and searches title + description
            pct_search = await task_services.list_tasks(
                session, project_id=1, search="100%"
            )
            assert [item.id for item in pct_search.items] == [t1.id]

            desc_search = await task_services.list_tasks(
                session, project_id=1, search="100_percent"
            )
            assert [item.id for item in desc_search.items] == [t4.id]

            # Assignee filter
            bob_tasks = await task_services.list_tasks(
                session, project_id=1, assignee_id=2
            )
            assert [item.id for item in bob_tasks.items] == [t1.id]

            # Unassigned filter
            unassigned_tasks = await task_services.list_tasks(
                session, project_id=1, unassigned=True
            )
            assert {item.id for item in unassigned_tasks.items} == {t2.id, t3.id, t5.id}

            # Backlog filter
            backlog_tasks = await task_services.list_tasks(
                session, project_id=1, backlog=True
            )
            assert {item.id for item in backlog_tasks.items} == {t1.id, t3.id, t5.id}

            # Overdue filter excludes DONE and CANCELLED and future/null due_date
            overdue_tasks = await task_services.list_tasks(
                session, project_id=1, overdue=True
            )
            assert [item.id for item in overdue_tasks.items] == [t1.id]

            # Pagination envelope + deterministic ordering
            page1 = await task_services.list_tasks(
                session,
                project_id=1,
                order_by=TaskOrderBy.CREATED_AT,
                order=SortOrder.ASCENDING,
                limit=2,
                offset=1,
            )
            assert page1.total == 5
            assert page1.limit == 2
            assert page1.offset == 1
            assert [item.id for item in page1.items] == [t2.id, t3.id]

            # Due date ordering puts nulls last in both directions with deterministic id tie-breaker
            due_asc = await task_services.list_tasks(
                session,
                project_id=1,
                order_by=TaskOrderBy.DUE_DATE,
                order=SortOrder.ASCENDING,
            )
            assert [item.id for item in due_asc.items] == [
                t1.id,
                t2.id,
                t3.id,
                t4.id,
                t5.id,
            ]

            due_desc = await task_services.list_tasks(
                session,
                project_id=1,
                order_by=TaskOrderBy.DUE_DATE,
                order=SortOrder.DESCENDING,
            )
            assert [item.id for item in due_desc.items] == [
                t4.id,
                t3.id,
                t2.id,
                t1.id,
                t5.id,
            ]

        asyncio.run(exercise())


def test_deterministic_ordering_tiebreakers_for_sprints_and_activity():
    with sqlite_async_session() as (session, sync_session):

        async def exercise():
            same_time = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)
            s1 = Sprint(
                project_id=1, name="S1", created_at=same_time, start_date=None, end_date=None
            )
            s2 = Sprint(
                project_id=1,
                name="S2",
                created_at=same_time,
                start_date=date(2026, 6, 10),
                end_date=date(2026, 6, 20),
            )
            s3 = Sprint(
                project_id=1,
                name="S3",
                created_at=same_time,
                start_date=date(2026, 6, 1),
                end_date=date(2026, 6, 5),
            )
            sync_session.add_all([s1, s2, s3])
            sync_session.flush()

            # Tie-breaker on Sprint.id when created_at matches
            sprint_page = await sprint_services.get_sprints(
                session,
                project_id=1,
                order_by=SprintOrderBy.CREATED_AT,
                order=SortOrder.DESCENDING,
                limit=2,
                offset=0,
            )
            assert sprint_page.total == 3
            assert [s.id for s in sprint_page.items] == [s3.id, s2.id]

            # Nullable start_date always nulls_last even on DESC
            by_start_desc = await sprint_services.get_sprints(
                session,
                project_id=1,
                order_by=SprintOrderBy.START_DATE,
                order=SortOrder.DESCENDING,
            )
            assert [s.id for s in by_start_desc.items] == [s2.id, s3.id, s1.id]

            # Task activity deterministic ordering & pagination envelope
            task = Task(project_id=1, created_by=1, title="Tie-break task")
            sync_session.add(task)
            sync_session.flush()
            a1 = TaskActivityLog(
                task_id=task.id,
                actor_id=1,
                action=ActivityAction.CREATED,
                changes={},
                created_at=same_time,
            )
            a2 = TaskActivityLog(
                task_id=task.id,
                actor_id=2,
                action=ActivityAction.MODIFIED,
                changes={"title": {"old": "A", "new": "B"}},
                created_at=same_time,
            )
            a3 = TaskActivityLog(
                task_id=task.id,
                actor_id=1,
                action=ActivityAction.ASSIGNED,
                changes={"assignee_id": {"old": None, "new": 2}},
                created_at=same_time,
            )
            sync_session.add_all([a1, a2, a3])
            sync_session.flush()

            act_page = await task_activity_log_services.list_tasks_activity(
                session, project_id=1, task_id=task.id, limit=2, offset=1
            )
            assert act_page.total == 3
            assert act_page.limit == 2
            assert act_page.offset == 1
            assert [item.id for item in act_page.items] == [a2.id, a1.id]

        asyncio.run(exercise())


def test_sprint_and_activity_services_validate_typed_inputs_before_db():
    session = MagicMock()
    session.execute = AsyncMock()
    session.add = MagicMock()

    with pytest.raises(SprintNameEmpty):
        asyncio.run(
            sprint_services.create_sprint(session, project_id=1, name="   ")
        )
    with pytest.raises(InvalidSprintData):
        asyncio.run(
            sprint_services.create_sprint(session, project_id=1, name=123)  # type: ignore[arg-type]
        )
    with pytest.raises(InvalidSprintData):
        asyncio.run(
            sprint_services.update_sprint(
                session, project_id=1, sprint_id=2, name=None  # type: ignore[arg-type]
            )
        )
    with pytest.raises(InvalidSprintData):
        asyncio.run(
            sprint_services.get_sprints(session, project_id=1, limit=True)  # type: ignore[arg-type]
        )
    with pytest.raises(InvalidTaskData):
        asyncio.run(
            task_activity_log_services.list_tasks_activity(
                session, project_id=1, task_id=3, limit=0
            )
        )

    session.execute.assert_not_awaited()
    session.add.assert_not_called()


def test_delete_sprint_locks_sprint_and_tasks_with_for_update():
    session = MagicMock()
    sprint = SimpleNamespace(id=2, project_id=1)
    task = SimpleNamespace(id=10, sprint_id=2)

    r_sprint = MagicMock()
    r_sprint.scalar_one_or_none.return_value = sprint
    r_tasks = MagicMock()
    r_tasks.scalars.return_value.all.return_value = [task]
    session.execute = AsyncMock(side_effect=[r_sprint, r_tasks])
    session.flush = AsyncMock()
    session.delete = AsyncMock()

    asyncio.run(
        sprint_services.delete_sprint(
            session, project_id=1, sprint_id=2, actor_id=7
        )
    )

    sprint_stmt = session.execute.call_args_list[0].args[0]
    tasks_stmt = session.execute.call_args_list[1].args[0]
    assert sprint_stmt._for_update_arg is not None
    assert tasks_stmt._for_update_arg is not None
    assert "task.deleted_at IS NULL" not in str(tasks_stmt)
    assert "deleted_at" not in str(tasks_stmt.whereclause)
    assert task.sprint_id is None
    activity = session.add.call_args.args[0]
    assert activity.actor_id == 7
    assert activity.changes == {"sprint_id": {"old": 2, "new": None}}
    session.delete.assert_awaited_once_with(sprint)


def test_route_dependencies_enforce_write_flag_on_writes_and_default_on_reads():
    root = Path(__file__).resolve().parents[2]
    expected_deps = {
        "app/routes/tasks.py": {
            "create_task_endpoint": True,
            "list_tasks_endpoint": False,
            "list_trashed_tasks_endpoint": False,
            "get_task_endpoint": False,
            "update_task_endpoint": True,
            "assign_task_endpoint": True,
            "delete_task_endpoint": True,
            "restore_task_endpoint": True,
            "assign_sprint_endpoint": True,
        },
        "app/routes/sprint.py": {
            "create_sprint": True,
            "list_sprints": False,
            "get_sprint": False,
            "update_sprint": True,
            "delete_sprint": True,
        },
        "app/routes/task_activity_log.py": {
            "get_task_activity": False,
        },
    }

    for rel_path, fn_expectations in expected_deps.items():
        tree = ast.parse((root / rel_path).read_text())
        seen = {}
        for node in tree.body:
            if isinstance(node, ast.AsyncFunctionDef) and node.name in fn_expectations:
                dep_calls = []
                for dec in node.decorator_list:
                    if isinstance(dec, ast.Call):
                        for kw in dec.keywords:
                            if kw.arg == "dependencies" and isinstance(kw.value, ast.List):
                                for elt in kw.value.elts:
                                    if (
                                        isinstance(elt, ast.Call)
                                        and isinstance(elt.func, ast.Name)
                                        and elt.func.id == "Depends"
                                        and elt.args
                                        and isinstance(elt.args[0], ast.Call)
                                    ):
                                        role_call = elt.args[0]
                                        assert isinstance(role_call.func, ast.Name)
                                        assert role_call.func.id == "require_project_role"
                                        assert role_call.args == []
                                        write_kw = [
                                            k for k in role_call.keywords if k.arg == "write"
                                        ]
                                        if fn_expectations[node.name]:
                                            assert len(write_kw) == 1
                                            assert isinstance(write_kw[0].value, ast.Constant)
                                            assert write_kw[0].value.value is True
                                        else:
                                            assert role_call.keywords == []
                                        dep_calls.append(role_call)
                assert len(dep_calls) == 1, f"{rel_path}:{node.name} missing dependency"
                seen[node.name] = True
        assert set(seen) == set(fn_expectations)


def _mock_result(value=None, rows=()):
    response = MagicMock()
    response.scalar_one_or_none.return_value = value
    response.scalar_one.return_value = value
    response.all.return_value = rows
    response.scalars.return_value.all.return_value = rows
    return response


@contextmanager
def route_test_client(role: UserRole = UserRole.TEAM_MEMBER):
    session = MagicMock(spec=AsyncSession)
    previous = app.dependency_overrides.copy()
    app.dependency_overrides[get_async_session] = lambda: session
    app.dependency_overrides[current_user] = lambda: SimpleNamespace(id=7)
    try:
        with TestClient(app) as client:
            yield client, session, role
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


def test_task_trash_restore_and_filter_routes():
    with route_test_client(UserRole.TEAM_MEMBER) as (client, session, role):
        now = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)
        trashed_task = SimpleNamespace(
            id=3,
            project_id=1,
            sprint_id=None,
            title="Trashed",
            description=None,
            status=TaskStatus.TODO,
            priority=TaskPriority.MEDIUM,
            assignee_id=None,
            created_by=7,
            story_points=None,
            due_date=None,
            created_at=now,
            updated_at=now,
            completed_at=None,
            deleted_at=now,
        )

        # GET /projects/1/tasks/trash is matched before /{task_id}
        def trash_execute(query, *args, **kwargs):
            sql = str(query)
            if "FROM project_membership" in sql:
                return _mock_result(SimpleNamespace(role=role))
            if "count(" in sql.lower():
                return _mock_result(1)
            return _mock_result(rows=[trashed_task])

        session.execute.side_effect = trash_execute
        trash_resp = client.get("/projects/1/tasks/trash", params={"limit": 10, "offset": 0})
        assert trash_resp.status_code == 200, trash_resp.text
        body = trash_resp.json()
        assert body["total"] == 1
        assert body["items"][0]["id"] == 3
        assert body["items"][0]["deleted_at"] is not None

        # POST /projects/1/tasks/3/restore works for TEAM_MEMBER
        session.execute.side_effect = [
            _mock_result(SimpleNamespace(role=role)),
            _mock_result(trashed_task),
        ]
        session.get.return_value = SimpleNamespace(id=1, archived_at=None)
        restore_resp = client.post("/projects/1/tasks/3/restore")
        assert restore_resp.status_code == 200, restore_resp.text
        assert restore_resp.json()["deleted_at"] is None

        # Mutually exclusive filters rejected with 422
        session.execute.side_effect = None
        session.execute.return_value = _mock_result(SimpleNamespace(role=role))
        bad_filter = client.get(
            "/projects/1/tasks", params={"backlog": "true", "sprint_id": 2}
        )
        assert bad_filter.status_code == 422

        # Strict boolean/int validation rejects bool for assignee_id / sprint_id
        for path, payload in (
            ("/projects/1/tasks/3/assignee", {"assignee_id": True}),
            ("/projects/1/tasks/3/sprint/", {"sprint_id": True}),
        ):
            session.execute.return_value = _mock_result(SimpleNamespace(role=role))
            resp = client.patch(path, json=payload)
            assert resp.status_code == 422


def test_sprint_and_activity_routes_pagination_and_actor_attribution():
    with route_test_client(UserRole.TEAM_MEMBER) as (client, session, role):
        now = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)
        sprint = SimpleNamespace(id=2, project_id=1)
        task_in_sprint = SimpleNamespace(id=10, sprint_id=2)

        session.get.return_value = SimpleNamespace(id=1, archived_at=None)
        session.execute.side_effect = [
            _mock_result(SimpleNamespace(role=role)),
            _mock_result(sprint),
            _mock_result(rows=[task_in_sprint]),
        ]
        del_resp = client.delete("/projects/1/sprints/2")
        assert del_resp.status_code == 204
        assert task_in_sprint.sprint_id is None
        added_log = session.add.call_args.args[0]
        assert added_log.actor_id == 7
        assert added_log.changes == {"sprint_id": {"old": 2, "new": None}}

        # Activity route returns pagination envelope & includes deleted tasks
        deleted_task = SimpleNamespace(id=3, project_id=1, deleted_at=now)
        log = SimpleNamespace(
            id=5,
            task_id=3,
            action=ActivityAction.DELETED,
            changes={},
            created_at=now,
        )
        session.execute.side_effect = [
            _mock_result(SimpleNamespace(role=role)),
            _mock_result(deleted_task),
            _mock_result(1),
            _mock_result(rows=[(log, "Alice")]),
        ]
        act_resp = client.get(
            "/projects/1/tasks/3/activity",
            params={"limit": 10, "offset": 0, "order": "asc"},
        )
        assert act_resp.status_code == 200, act_resp.text
        assert act_resp.json()["total"] == 1
        assert act_resp.json()["limit"] == 10
        assert act_resp.json()["offset"] == 0
        assert act_resp.json()["items"][0]["action"] == "DELETED"
        assert act_resp.json()["items"][0]["actor_name"] == "Alice"

