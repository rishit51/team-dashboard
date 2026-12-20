import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.sprints import SprintNotFound
from app.core.exceptions.tasks import InvalidTaskData
from app.db.task_activity_log import ActivityAction
from app.db.tasks import TaskPriority, TaskStatus
from app.schemas.tasks import TaskUpdate
from app.services import task_services


@pytest.mark.parametrize(
    "updates",
    [
        {"title": None},
        {"title": "   "},
        {"title": "x" * 256},
        {"status": None},
        {"priority": None},
        {"story_points": -1},
        {"story_points": 32768},
        {"story_points": True},
        {"assignee_id": 8},
        {"project_id": 2},
    ],
)
def test_service_rejects_invalid_updates_before_reading_or_mutating_tasks(updates):
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidTaskData):
        asyncio.run(
            task_services.update_task(
                session, task_id=3, project_id=1, actor_id=7, updates=updates
            )
        )
    session.execute.assert_not_awaited()
    session.add.assert_not_called()
    session.flush.assert_not_awaited()


@pytest.mark.parametrize(
    "kwargs",
    [
        {"story_points": -1},
        {"story_points": 32768},
        {"story_points": 1.5},
        {"story_points": True},
        {"sprint_id": 0},
        {"sprint_id": -2},
        {"sprint_id": True},
        {"title": "   "},
    ],
)
def test_service_rejects_invalid_task_creation(kwargs):
    session = MagicMock(spec=AsyncSession)
    params = {"title": "Task", **kwargs}
    with pytest.raises(InvalidTaskData):
        asyncio.run(
            task_services.create_task(
                session, project_id=1, created_by=7, **params
            )
        )
    session.get.assert_not_awaited()
    session.execute.assert_not_awaited()
    session.add.assert_not_called()


@pytest.mark.parametrize("assignee_id", [0, -1, True, "8"])
def test_service_rejects_invalid_assignee_id_before_reading(assignee_id):
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidTaskData):
        asyncio.run(
            task_services.assign_task(
                session, task_id=3, project_id=1, actor_id=7, assignee_id=assignee_id
            )
        )
    session.execute.assert_not_awaited()
    session.add.assert_not_called()


@pytest.mark.parametrize("sprint_id", [0, -1, True, "2"])
def test_service_rejects_invalid_sprint_assign_id_before_reading(sprint_id):
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidTaskData):
        asyncio.run(
            task_services.assign_task_to_sprint(
                session, task_id=3, project_id=1, actor_id=7, sprint_id=sprint_id
            )
        )
    session.execute.assert_not_awaited()
    session.add.assert_not_called()


@pytest.mark.parametrize(
    "filters",
    [
        {"limit": 0},
        {"limit": 101},
        {"limit": True},
        {"offset": -1},
        {"offset": True},
        {"sprint_id": 0},
        {"assignee_id": 0},
        {"backlog": True, "sprint_id": 2},
        {"unassigned": True, "assignee_id": 8},
    ],
)
def test_service_rejects_invalid_list_filters_before_querying(filters):
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidTaskData):
        asyncio.run(task_services.list_tasks(session, project_id=1, **filters))
    session.execute.assert_not_awaited()


def test_create_task_uses_project_scoped_sprint_lookup_with_for_update():
    session = MagicMock(spec=AsyncSession)
    session.get = AsyncMock(return_value=SimpleNamespace(id=1))
    response = MagicMock()
    response.scalar_one_or_none.return_value = None
    session.execute = AsyncMock(return_value=response)

    with pytest.raises(SprintNotFound):
        asyncio.run(
            task_services.create_task(
                session, project_id=1, created_by=7, title="Task", sprint_id=99
            )
        )
    stmt = session.execute.call_args.args[0]
    sql = str(stmt)
    assert "sprints.project_id =" in sql
    assert stmt._for_update_arg is not None
    session.add.assert_not_called()


def test_unassignment_clears_assignee_and_records_audit_diff():
    task = SimpleNamespace(id=3, assignee_id=8)
    session = MagicMock(spec=AsyncSession)
    response = MagicMock()
    response.scalar_one_or_none.return_value = task
    session.execute = AsyncMock(return_value=response)
    updated = asyncio.run(
        task_services.assign_task(
            session, task_id=3, project_id=1, actor_id=7, assignee_id=None
        )
    )
    assert updated.assignee_id is None
    stmt = session.execute.call_args.args[0]
    assert stmt._for_update_arg is not None
    activity = session.add.call_args.args[0]
    assert activity.action == ActivityAction.ASSIGNED
    assert activity.changes == {"assignee_id": {"old": 8, "new": None}}
    assert session.execute.await_count == 1


def test_unassigning_an_unassigned_task_does_not_add_activity():
    task = SimpleNamespace(id=3, assignee_id=None)
    session = MagicMock(spec=AsyncSession)
    response = MagicMock()
    response.scalar_one_or_none.return_value = task
    session.execute = AsyncMock(return_value=response)
    asyncio.run(
        task_services.assign_task(
            session, task_id=3, project_id=1, actor_id=7, assignee_id=None
        )
    )
    session.add.assert_not_called()
    session.flush.assert_not_awaited()


def test_update_and_delete_use_for_update_and_aware_utc_datetimes():
    task = SimpleNamespace(
        id=3,
        title="Task",
        description=None,
        status=TaskStatus.TODO,
        priority=TaskPriority.MEDIUM,
        story_points=None,
        due_date=None,
        completed_at=None,
        deleted_at=None,
    )
    session = MagicMock(spec=AsyncSession)
    response = MagicMock()
    response.scalar_one_or_none.return_value = task
    session.execute = AsyncMock(return_value=response)

    updated = asyncio.run(
        task_services.update_task(
            session,
            task_id=3,
            project_id=1,
            actor_id=7,
            updates=TaskUpdate(status=TaskStatus.DONE),
        )
    )
    assert updated.completed_at is not None
    assert updated.completed_at.tzinfo == timezone.utc
    assert session.execute.call_args.args[0]._for_update_arg is not None

    deleted = asyncio.run(
        task_services.soft_delete_task(session, task_id=3, project_id=1, actor_id=7)
    )
    assert deleted.deleted_at is not None
    assert deleted.deleted_at.tzinfo == timezone.utc
    assert session.execute.call_args.args[0]._for_update_arg is not None

    restored = asyncio.run(
        task_services.restore_task(session, task_id=3, project_id=1, actor_id=7)
    )
    assert restored.deleted_at is None
    assert session.execute.call_args.args[0]._for_update_arg is not None
    assert isinstance(restored.completed_at, datetime)
