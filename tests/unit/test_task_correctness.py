import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.tasks import InvalidTaskData
from app.db.task_activity_log import ActivityAction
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


@pytest.mark.parametrize("points", [-1, 32768, 1.5, True])
def test_service_rejects_invalid_task_creation(points):
    session = MagicMock(spec=AsyncSession)
    with pytest.raises(InvalidTaskData):
        asyncio.run(
            task_services.create_task(
                session, project_id=1, created_by=7, title="Task", story_points=points
            )
        )
    session.get.assert_not_awaited()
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
