import asyncio
from contextlib import contextmanager
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.core.exceptions.tasks import AssigneeNotProjectMember, InvalidTaskData
from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.db.task_activity_log import ActivityAction
from app.db.tasks import TaskPriority, TaskStatus
from app.main import app
from app.services import task_services


def _result(value=None):
    response = MagicMock()
    response.scalar_one_or_none.return_value = value
    return response


@contextmanager
def _route_client(role: UserRole = UserRole.TEAM_MEMBER):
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


@pytest.mark.parametrize(
    "kwargs",
    [
        {"status": None},
        {"status": "NOT_A_STATUS"},
        {"assignee_id": 0},
        {"assignee_id": -3},
        {"assignee_id": True},
        {"assignee_id": False},
        {"assignee_id": "8"},
        {"assignee_id": 1.5},
    ],
)
def test_create_task_rejects_invalid_status_or_assignee_before_db(kwargs):
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidTaskData):
        asyncio.run(
            task_services.create_task(
                session, project_id=1, created_by=7, title="Task", **kwargs
            )
        )
    session.get.assert_not_awaited()
    session.execute.assert_not_awaited()
    session.add.assert_not_called()


def test_create_task_preserves_defaults_and_skips_membership_query_when_unassigned():
    session = MagicMock(spec=AsyncSession)
    session.get = AsyncMock(return_value=SimpleNamespace(id=1))
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    def add_item(obj):
        if getattr(obj, "id", None) is None:
            obj.id = 42

    session.add.side_effect = add_item

    task = asyncio.run(
        task_services.create_task(session, project_id=1, created_by=7, title="Default")
    )

    assert task.status == TaskStatus.TODO
    assert task.priority == TaskPriority.MEDIUM
    assert task.assignee_id is None
    assert task.completed_at is None
    session.execute.assert_not_awaited()

    activity = session.add.call_args_list[1].args[0]
    assert activity.action == ActivityAction.CREATED
    assert activity.changes == {
        "title": "Default",
        "status": "TODO",
        "priority": "MEDIUM",
    }


@pytest.mark.parametrize(
    "initial_status",
    [
        TaskStatus.IN_PROGRESS,
        TaskStatus.IN_REVIEW,
        TaskStatus.BLOCKED,
        TaskStatus.CANCELLED,
    ],
)
def test_create_task_with_non_done_initial_status_leaves_completed_at_none(
    initial_status,
):
    session = MagicMock(spec=AsyncSession)
    session.get = AsyncMock(return_value=SimpleNamespace(id=1))
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    def add_item(obj):
        if getattr(obj, "id", None) is None:
            obj.id = 15

    session.add.side_effect = add_item

    task = asyncio.run(
        task_services.create_task(
            session,
            project_id=1,
            created_by=7,
            title="Initial status",
            status=initial_status,
        )
    )

    assert task.status == initial_status
    assert task.completed_at is None
    activity = session.add.call_args_list[1].args[0]
    assert activity.action == ActivityAction.CREATED
    assert activity.changes == {
        "title": "Initial status",
        "status": initial_status.value,
        "priority": "MEDIUM",
    }


def test_create_task_with_done_status_and_member_assignee_sets_utc_completed_at_and_audit():
    session = MagicMock(spec=AsyncSession)
    session.get = AsyncMock(return_value=SimpleNamespace(id=1))
    session.execute = AsyncMock(return_value=_result(SimpleNamespace(id=99)))
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    def add_item(obj):
        if getattr(obj, "id", None) is None:
            obj.id = 21

    session.add.side_effect = add_item

    task = asyncio.run(
        task_services.create_task(
            session,
            project_id=1,
            created_by=7,
            title="Already done",
            status=TaskStatus.DONE,
            priority=TaskPriority.HIGH,
            assignee_id=8,
        )
    )

    assert task.status == TaskStatus.DONE
    assert task.assignee_id == 8
    assert isinstance(task.completed_at, datetime)
    assert task.completed_at.tzinfo == timezone.utc

    membership_stmt = session.execute.call_args.args[0]
    assert "FROM project_membership" in str(membership_stmt)
    assert membership_stmt._for_update_arg is not None

    activity = session.add.call_args_list[1].args[0]
    assert activity.action == ActivityAction.CREATED
    assert activity.changes == {
        "title": "Already done",
        "status": "DONE",
        "priority": "HIGH",
        "assignee_id": 8,
    }


def test_create_task_rejects_non_member_assignee_without_adding_task_or_activity():
    session = MagicMock(spec=AsyncSession)
    session.get = AsyncMock(return_value=SimpleNamespace(id=1))
    session.execute = AsyncMock(return_value=_result(None))
    session.flush = AsyncMock()

    with pytest.raises(AssigneeNotProjectMember):
        asyncio.run(
            task_services.create_task(
                session,
                project_id=1,
                created_by=7,
                title="Unassignable",
                status=TaskStatus.DONE,
                assignee_id=99,
            )
        )

    session.add.assert_not_called()
    session.flush.assert_not_awaited()


def test_create_task_route_supports_initial_status_and_assignee_and_validates_membership():
    with _route_client(UserRole.TEAM_MEMBER) as (client, session, role):
        now = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)

        def populate(obj):
            if getattr(obj, "id", None) is None:
                obj.id = 12
            if hasattr(obj, "created_at") and getattr(obj, "created_at", None) is None:
                obj.created_at = now
            if hasattr(obj, "updated_at") and getattr(obj, "updated_at", None) is None:
                obj.updated_at = now

        session.get.return_value = SimpleNamespace(id=1, archived_at=None)
        session.add.side_effect = populate
        session.execute.side_effect = [
            _result(SimpleNamespace(role=role)),
            _result(SimpleNamespace(id=5, project_id=1, user_id=8)),
        ]

        resp = client.post(
            "/projects/1/tasks",
            json={
                "title": "  Ship feature  ",
                "status": "DONE",
                "priority": "CRITICAL",
                "assignee_id": 8,
            },
        )
        assert resp.status_code == 201, resp.text
        body = resp.json()
        assert body["title"] == "Ship feature"
        assert body["status"] == "DONE"
        assert body["priority"] == "CRITICAL"
        assert body["assignee_id"] == 8
        assert body["completed_at"] is not None

        # Reject non-member assignee with 400 and no writes
        session.add.reset_mock()
        session.flush.reset_mock()
        session.execute.side_effect = [
            _result(SimpleNamespace(role=role)),
            _result(None),
        ]
        bad_assignee = client.post(
            "/projects/1/tasks",
            json={"title": "Bad", "assignee_id": 99},
        )
        assert bad_assignee.status_code == 400
        assert bad_assignee.json() == {
            "detail": "Assignee is not a member of this project",
            "code": "assignee_not_project_member",
        }
        session.add.assert_not_called()
        session.flush.assert_not_awaited()

        # Reject invalid payloads with 422 and no writes
        for payload in (
            {"title": "Bad", "status": None},
            {"title": "Bad", "status": "BOGUS"},
            {"title": "Bad", "assignee_id": 0},
            {"title": "Bad", "assignee_id": -1},
            {"title": "Bad", "assignee_id": True},
            {"title": "Bad", "assignee_id": "8"},
        ):
            session.execute.side_effect = None
            session.execute.return_value = _result(SimpleNamespace(role=role))
            invalid = client.post("/projects/1/tasks", json=payload)
            assert invalid.status_code == 422, (payload, invalid.text)
            session.add.assert_not_called()
            session.flush.assert_not_awaited()
