import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.core.exceptions.comments import (
    CommentNotFound,
    CommentPermissionDenied,
    InvalidCommentData,
    InvalidReply,
)
from app.core.exceptions.membership import ProjectAccessDenied
from app.core.exceptions.projects import ProjectArchived
from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.main import app
from app.schemas.comments import CommentRecord
from app.services import comment_services as svc


def result(value=None, rows=()):
    response = MagicMock()
    response.scalar_one_or_none.return_value = value
    response.scalar_one.return_value = value
    response.all.return_value = rows
    return response


def comment(**updates):
    fields = dict(
        id=10,
        task_id=3,
        author_id=7,
        parent_id=None,
        body="Original",
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        updated_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        deleted_at=None,
    )
    return SimpleNamespace(**(fields | updates))


def active_project(**updates):
    fields = dict(id=1, name="Project", archived_at=None)
    return SimpleNamespace(**(fields | updates))


def session_for(*values, project=None):
    session = MagicMock(spec=AsyncSession)
    session.execute.side_effect = [result(value) for value in values]
    session.get.return_value = active_project() if project is None else project
    return session


@pytest.mark.parametrize("parent_id", [None, 10])
def test_create_comment_and_reply(parent_id):
    values = [
        SimpleNamespace(role=UserRole.TEAM_MEMBER),
        SimpleNamespace(id=3),
    ]
    if parent_id is not None:
        values.append(comment())
    session = session_for(*values)
    created = asyncio.run(
        svc.create_comment(
            session,
            project_id=1,
            task_id=3,
            author_id=7,
            body="  Hello  ",
            parent_id=parent_id,
        )
    )
    assert created.body == "Hello"
    assert created.parent_id == parent_id
    assert created.task_id == 3
    session.flush.assert_awaited_once()
    session.commit.assert_not_awaited()


@pytest.mark.parametrize("parent", [comment(parent_id=9), None])
def test_invalid_reply_parent_does_not_write(parent):
    session = session_for(
        SimpleNamespace(role=UserRole.TEAM_MEMBER),
        SimpleNamespace(id=3),
        parent,
    )
    with pytest.raises(InvalidReply if parent else CommentNotFound):
        asyncio.run(
            svc.create_comment(
                session,
                project_id=1,
                task_id=3,
                author_id=7,
                body="Reply",
                parent_id=10,
            )
        )
    query = session.execute.call_args.args[0]
    assert "comments.task_id =" in str(query)
    assert query.compile().params["task_id_1"] == 3
    session.add.assert_not_called()


@pytest.mark.parametrize("body", ["", "  ", None])
def test_invalid_body_is_rejected_by_service(body):
    session = session_for()
    with pytest.raises(InvalidCommentData):
        asyncio.run(
            svc.create_comment(session, project_id=1, task_id=3, author_id=7, body=body)
        )
    session.execute.assert_not_awaited()


def test_author_can_edit_but_not_reparent():
    existing = comment(parent_id=8)
    session = session_for(
        SimpleNamespace(role=UserRole.TEAM_MEMBER),
        SimpleNamespace(id=3),
        existing,
    )
    updated = asyncio.run(
        svc.update_comment(
            session,
            project_id=1,
            task_id=3,
            comment_id=10,
            actor_id=7,
            body=" Edited ",
        )
    )
    assert updated.body == "Edited"
    assert updated.parent_id == 8


@pytest.mark.parametrize(
    "existing,error",
    [
        (comment(author_id=8), CommentPermissionDenied),
        (comment(deleted_at=datetime(2026, 1, 2, tzinfo=timezone.utc)), CommentNotFound),
    ],
)
def test_edit_permission_and_deleted_comment(existing, error):
    session = session_for(
        SimpleNamespace(role=UserRole.MANAGER),
        SimpleNamespace(id=3),
        existing,
    )
    with pytest.raises(error):
        asyncio.run(
            svc.update_comment(
                session,
                project_id=1,
                task_id=3,
                comment_id=10,
                actor_id=7,
                body="Edited",
            )
        )
    session.flush.assert_not_awaited()


@pytest.mark.parametrize("role", [UserRole.TEAM_MEMBER, UserRole.MANAGER])
@pytest.mark.parametrize("actor_id", [7, 8])
def test_any_member_can_delete_without_deleting_replies(role, actor_id):
    existing = comment()
    session = session_for(
        SimpleNamespace(role=role),
        SimpleNamespace(id=3),
        existing,
    )
    asyncio.run(
        svc.delete_comment(
            session, project_id=1, task_id=3, comment_id=10, actor_id=actor_id
        )
    )
    assert existing.deleted_at is not None
    assert existing.deleted_at.tzinfo == timezone.utc
    assert existing.body == ""
    session.delete.assert_not_awaited()
    session.commit.assert_not_awaited()


@pytest.mark.parametrize("action", ["create", "update", "delete"])
def test_non_member_cannot_mutate_comments_directly(action):
    session = session_for(None)
    with pytest.raises(ProjectAccessDenied):
        if action == "create":
            asyncio.run(
                svc.create_comment(
                    session, project_id=1, task_id=3, author_id=99, body="Hi"
                )
            )
        elif action == "update":
            asyncio.run(
                svc.update_comment(
                    session,
                    project_id=1,
                    task_id=3,
                    comment_id=10,
                    actor_id=99,
                    body="Edit",
                )
            )
        else:
            asyncio.run(
                svc.delete_comment(
                    session, project_id=1, task_id=3, comment_id=10, actor_id=99
                )
            )
    session.flush.assert_not_awaited()


@pytest.mark.parametrize("action", ["create", "update", "delete"])
def test_archived_project_rejects_comment_writes_in_service(action):
    archived = active_project(archived_at=datetime(2026, 2, 1, tzinfo=timezone.utc))
    session = session_for(SimpleNamespace(role=UserRole.MANAGER), project=archived)
    with pytest.raises(ProjectArchived):
        if action == "create":
            asyncio.run(
                svc.create_comment(
                    session, project_id=1, task_id=3, author_id=7, body="Hi"
                )
            )
        elif action == "update":
            asyncio.run(
                svc.update_comment(
                    session,
                    project_id=1,
                    task_id=3,
                    comment_id=10,
                    actor_id=7,
                    body="Edit",
                )
            )
        else:
            asyncio.run(
                svc.delete_comment(
                    session, project_id=1, task_id=3, comment_id=10, actor_id=7
                )
            )
    session.flush.assert_not_awaited()


@pytest.mark.parametrize("parent_id", [None, 10])
def test_lists_page_threads_or_replies_with_safe_placeholders(parent_id):
    session = MagicMock(spec=AsyncSession)
    deleted = comment(
        parent_id=parent_id,
        deleted_at=datetime(2026, 1, 2),
        body="Secret old text",
    )
    results = [result(SimpleNamespace(id=3))]
    if parent_id is not None:
        results.append(result(comment(deleted_at=datetime(2026, 1, 2))))
    session.execute.side_effect = results + [
        result(4),
        result(rows=[(deleted, "Author", 2)]),
    ]
    page = asyncio.run(
        svc.list_comments(
            session, project_id=1, task_id=3, parent_id=parent_id, limit=2, offset=1
        )
    )
    assert (page.total, page.limit, page.offset) == (4, 2, 1)
    assert page.items[0].body == "Comment deleted"
    assert page.items[0].reply_count == 2
    assert page.items[0].created_at.tzinfo == timezone.utc
    assert page.items[0].deleted_at.tzinfo == timezone.utc
    query = str(session.execute.call_args.args[0])
    assert "comments.created_at ASC, comments.id ASC" in query
    assert (
        "comments.parent_id IS NULL" if parent_id is None else "comments.parent_id ="
    ) in query


def test_comment_record_normalizes_timestamps_to_aware_utc():
    record = CommentRecord.model_validate(
        comment(
            created_at=datetime(2026, 1, 1, 12, 0),
            updated_at=datetime(2026, 1, 1, 12, 0),
            deleted_at=None,
        )
    )
    assert record.created_at.tzinfo == timezone.utc
    assert record.updated_at.tzinfo == timezone.utc
    assert record.deleted_at is None


@pytest.fixture
def client_session():
    session = MagicMock(spec=AsyncSession)
    session.get.return_value = active_project()
    previous = app.dependency_overrides.copy()
    app.dependency_overrides[get_async_session] = lambda: session
    app.dependency_overrides[current_user] = lambda: SimpleNamespace(id=7)
    try:
        with TestClient(app) as client:
            yield client, session
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


BASE = "/projects/1/tasks/3/comments"


@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("get", BASE, None),
        ("post", BASE, {"body": "Hi"}),
        ("patch", BASE + "/10", {"body": "Edit"}),
        ("delete", BASE + "/10", None),
    ],
)
def test_all_routes_require_project_membership(client_session, method, path, payload):
    client, session = client_session
    session.execute.return_value = result()
    response = client.request(method, path, json=payload)
    assert response.status_code == 403
    session.flush.assert_not_awaited()


def test_archived_project_allows_comment_reads_and_blocks_writes(client_session):
    client, session = client_session
    session.get.return_value = active_project(
        archived_at=datetime(2026, 2, 1, tzinfo=timezone.utc)
    )
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(SimpleNamespace(id=3)),
        result(0),
        result(rows=[]),
    ]
    read_response = client.get(BASE)
    assert read_response.status_code == 200
    assert read_response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    for method, path, payload in [
        ("post", BASE, {"body": "Hi"}),
        ("patch", BASE + "/10", {"body": "Edit"}),
        ("delete", BASE + "/10", None),
    ]:
        session.execute.side_effect = None
        session.execute.return_value = result(
            SimpleNamespace(role=UserRole.TEAM_MEMBER)
        )
        write_response = client.request(method, path, json=payload)
        assert write_response.status_code == 409


@pytest.mark.parametrize(
    "payload",
    [
        {"body": "  "},
        {"body": None},
        {"body": "Hi", "parent_id": 0},
        {"body": "Hi", "author_id": 9},
    ],
)
def test_create_route_validates_input(client_session, payload):
    client, session = client_session
    session.execute.return_value = result(SimpleNamespace(role=UserRole.TEAM_MEMBER))
    assert client.post(BASE, json=payload).status_code == 422


def test_reply_to_reply_returns_400(client_session):
    client, session = client_session
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(SimpleNamespace(id=3)),
        result(comment(parent_id=8)),
    ]
    assert client.post(BASE, json={"body": "Hi", "parent_id": 10}).status_code == 400


def test_route_rejects_reparenting(client_session):
    client, session = client_session
    session.execute.return_value = result(SimpleNamespace(role=UserRole.MANAGER))
    assert client.patch(BASE + "/10", json={"body": "Hi", "parent_id": 8}).status_code == 422


def test_delete_route_returns_204_for_any_member(client_session):
    client, session = client_session
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(SimpleNamespace(id=3)),
        result(comment(author_id=8)),
    ]
    response = client.delete(BASE + "/10")
    assert response.status_code == 204
    assert response.content == b""


def test_missing_or_deleted_task_returns_404(client_session):
    client, session = client_session
    session.execute.side_effect = [
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(SimpleNamespace(role=UserRole.TEAM_MEMBER)),
        result(),
    ]
    assert client.post(BASE, json={"body": "Hi"}).status_code == 404


def test_comment_routes_require_authentication():
    with TestClient(app) as client:
        assert client.get(BASE).status_code == 401


def test_thread_lifecycle_against_sqlite():
    """Exercise actual joins, counts, parent scoping and persistence without Docker."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from app.db.base import Base
    from app.db.comments import Comment
    from app.db.project import Project
    from app.db.roles import ProjectMembership
    from app.db.sprints import Sprint
    from app.db.tasks import Task
    from app.db.users import User

    engine = create_engine("sqlite://")
    Base.metadata.create_all(
        engine,
        tables=[
            User.__table__,
            Project.__table__,
            ProjectMembership.__table__,
            Sprint.__table__,
            Task.__table__,
            Comment.__table__,
        ],
    )

    class AsyncAdapter:
        def __init__(self, session):
            self.session = session

        def add(self, value):
            self.session.add(value)

        async def get(self, model, key):
            return self.session.get(model, key)

        async def execute(self, query):
            return self.session.execute(query)

        async def flush(self):
            self.session.flush()

        async def refresh(self, value):
            self.session.refresh(value)

    async def exercise(session):
        root = await svc.create_comment(
            session, project_id=1, task_id=3, author_id=7, body="Root"
        )
        reply = await svc.create_comment(
            session,
            project_id=1,
            task_id=3,
            author_id=8,
            body="Reply",
            parent_id=root.id,
        )
        with pytest.raises(InvalidReply):
            await svc.create_comment(
                session,
                project_id=1,
                task_id=3,
                author_id=7,
                body="Nested",
                parent_id=reply.id,
            )
        with pytest.raises(CommentNotFound):
            await svc.create_comment(
                session,
                project_id=1,
                task_id=4,
                author_id=7,
                body="Wrong task",
                parent_id=root.id,
            )
        page = await svc.list_comments(session, project_id=1, task_id=3)
        assert page.total == 1
        assert page.items[0].reply_count == 1
        assert page.items[0].author_name == "Author"
        # Any member can delete another member's comment, but cannot edit it.
        with pytest.raises(CommentPermissionDenied):
            await svc.update_comment(
                session,
                project_id=1,
                task_id=3,
                comment_id=reply.id,
                actor_id=7,
                body="Hijacked",
            )
        await svc.delete_comment(
            session, project_id=1, task_id=3, comment_id=root.id, actor_id=8
        )
        page = await svc.list_comments(session, project_id=1, task_id=3)
        assert page.items[0].body == "Comment deleted"
        replies = await svc.list_comments(
            session, project_id=1, task_id=3, parent_id=root.id
        )
        assert replies.total == 1
        assert replies.items[0].body == "Reply"
        updated = await svc.update_comment(
            session,
            project_id=1,
            task_id=3,
            comment_id=reply.id,
            actor_id=8,
            body="Edited reply",
        )
        assert updated.body == "Edited reply"
        empty = await svc.list_comments(session, project_id=1, task_id=3, offset=1)
        assert empty.total == 1 and empty.items == []

    try:
        with Session(engine) as sync_session:
            sync_session.add_all(
                [
                    User(
                        id=7,
                        email="author@example.com",
                        name="Author",
                        hashed_password="unused",
                    ),
                    User(
                        id=8,
                        email="member@example.com",
                        name="Member",
                        hashed_password="unused",
                    ),
                    Project(id=1, name="Project", description=""),
                ]
            )
            sync_session.flush()
            sync_session.add_all(
                [
                    ProjectMembership(
                        project_id=1, user_id=7, role=UserRole.TEAM_MEMBER
                    ),
                    ProjectMembership(
                        project_id=1, user_id=8, role=UserRole.TEAM_MEMBER
                    ),
                    Task(id=3, project_id=1, created_by=7, title="Task"),
                    Task(id=4, project_id=1, created_by=7, title="Other task"),
                ]
            )
            sync_session.flush()
            asyncio.run(exercise(AsyncAdapter(sync_session)))
    finally:
        engine.dispose()


@pytest.mark.parametrize("parent_id", [None, 10])
def test_mentions_validate_project_members_and_canonicalize_names(parent_id):
    values = [
        SimpleNamespace(role=UserRole.TEAM_MEMBER),
        SimpleNamespace(id=3),
    ]
    if parent_id:
        values.append(comment())
    session = session_for(*values)
    session.execute.side_effect = list(session.execute.side_effect) + [
        result(rows=[(8, "Lee Smith", "lee@example.com")])
    ]
    created = asyncio.run(
        svc.create_comment(
            session,
            project_id=1,
            task_id=3,
            author_id=7,
            parent_id=parent_id,
            body="Hi @[spoofed](user:8) and @[Lee](user:8)",
        )
    )
    assert created.body == "Hi @[Lee Smith](user:8) and @[Lee Smith](user:8)"
    query = session.execute.call_args.args[0]
    assert query.compile().params["project_id_1"] == 1


@pytest.mark.parametrize("editing", [False, True])
def test_mentions_reject_nonmembers_without_writing(editing):
    existing = comment()
    values = [SimpleNamespace(role=UserRole.TEAM_MEMBER), SimpleNamespace(id=3)]
    if editing:
        values.append(existing)
    session = session_for(*values)
    session.execute.side_effect = list(session.execute.side_effect) + [result(rows=[])]
    with pytest.raises(InvalidCommentData, match="members of this project"):
        if editing:
            asyncio.run(
                svc.update_comment(
                    session,
                    project_id=1,
                    task_id=3,
                    actor_id=7,
                    comment_id=10,
                    body="@[Outsider](user:99)",
                )
            )
        else:
            asyncio.run(
                svc.create_comment(
                    session,
                    project_id=1,
                    task_id=3,
                    author_id=7,
                    body="@[Outsider](user:99)",
                )
            )
    assert existing.body == "Original"
    session.add.assert_not_called()
    session.flush.assert_not_awaited()


def test_edit_can_remove_mentions():
    existing = comment(body="@[Lee](user:8)")
    session = session_for(
        SimpleNamespace(role=UserRole.TEAM_MEMBER),
        SimpleNamespace(id=3),
        existing,
    )
    updated = asyncio.run(
        svc.update_comment(
            session,
            project_id=1,
            task_id=3,
            comment_id=10,
            actor_id=7,
            body="No mention",
        )
    )
    assert updated.body == "No mention"
