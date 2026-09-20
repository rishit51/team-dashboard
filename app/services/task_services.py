from datetime import date, datetime
from enum import Enum

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.sprints import SprintNotFound
from app.core.exceptions.tasks import TaskNotFound
from app.db.project import Project
from app.db.roles import ProjectMembership
from app.db.sprints import Sprint
from app.db.task_activity_log import ActivityAction, TaskActivityLog
from app.db.tasks import Task, TaskPriority, TaskStatus
from app.services.sprint_services import get_sprint


async def create_task(
    session: AsyncSession,
    *,
    project_id: int,
    created_by: int,
    title: str,
    description: str | None = None,
    priority: TaskPriority = TaskPriority.MEDIUM,
    story_points: int | None = None,
    sprint_id: int | None = None,
    due_date=None,
) -> Task:
    """
    Create a task and its CREATED activity log in the same transaction.

    Authorization is handled by the route dependency.
    """

    project = await session.get(Project, project_id)

    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )

    if sprint_id is not None:
        sprint = await session.get(Sprint, sprint_id)

        if sprint is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Sprint not found",
            )

        if sprint.project_id != project_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Sprint does not belong to this project",
            )

    task = Task(
        project_id=project_id,
        title=title,
        description=description,
        priority=priority,
        status=TaskStatus.TODO,
        assignee_id=None,
        created_by=created_by,
        story_points=story_points,
        sprint_id=sprint_id,
        due_date=due_date,
    )

    session.add(task)

    await session.flush()

    activity = TaskActivityLog(
        task_id=task.id,
        actor_id=created_by,
        action=ActivityAction.CREATED,
        changes={
            "title": title,
            "status": TaskStatus.TODO.value,
            "priority": priority.value,
        },
    )

    session.add(activity)

    await session.flush()
    await session.refresh(task)

    return task


async def list_tasks(
    session: AsyncSession,
    *,
    project_id: int,
    task_status: TaskStatus | None = None,
    priority: TaskPriority | None = None,
    sprint_id: int | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[Task]:
    """
    List non-deleted tasks for a project.
    """
    query = (
        select(Task)
        .where(
            Task.project_id == project_id,
            Task.deleted_at.is_(None),
        )
        .order_by(Task.created_at.desc(), Task.id.desc())
        .limit(limit)
        .offset(offset)
    )

    if task_status is not None:
        query = query.where(Task.status == task_status)

    if priority is not None:
        query = query.where(Task.priority == priority)

    if sprint_id is not None:
        query = query.where(Task.sprint_id == sprint_id)

    result = await session.execute(query)

    return list(result.scalars().all())


async def get_task(
    session: AsyncSession,
    *,
    task_id: int,
    project_id: int,
) -> Task:
    query = select(Task).where(
        Task.id == task_id,
        Task.project_id == project_id,
        Task.deleted_at.is_(None),
    )
    result = await session.execute(query)
    task = result.scalar_one_or_none()

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task does not exist.",
        )

    return task


def _serialize(value):
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


async def update_task(
    session: AsyncSession,
    *,
    task_id: int,
    project_id: int,
    actor_id: int,
    updates: dict,
) -> Task:
    """
    Update supplied fields only. assignee_id is not accepted here — see assign_task().
    """
    task = await get_task(session, task_id=task_id, project_id=project_id)

    if "sprint_id" in updates and updates["sprint_id"] is not None:
        sprint = await session.get(Sprint, updates["sprint_id"])
        if sprint is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Sprint not found"
            )
        if sprint.project_id != project_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Sprint does not belong to this project",
            )

    changes = {}
    for field, new_value in updates.items():
        old_value = getattr(task, field)
        if old_value != new_value:
            changes[field] = {
                "old": _serialize(old_value),
                "new": _serialize(new_value),
            }
            setattr(task, field, new_value)

    if "status" in changes:
        if updates["status"] == TaskStatus.DONE:
            task.completed_at = datetime.utcnow()
        elif changes["status"]["old"] == TaskStatus.DONE.value:
            task.completed_at = None

    if not changes:
        return task

    activity = TaskActivityLog(
        task_id=task.id,
        actor_id=actor_id,
        action=ActivityAction.MODIFIED,
        changes=changes,
    )
    session.add(activity)

    await session.flush()
    await session.refresh(task)

    return task


async def assign_task(
    session: AsyncSession,
    *,
    task_id: int,
    project_id: int,
    actor_id: int,
    assignee_id: int | None,
) -> Task:
    """
    Assign or unassign a task. Validates the assignee has project membership.
    """
    task = await get_task(session, task_id=task_id, project_id=project_id)

    if assignee_id is not None:
        result = await session.execute(
            select(ProjectMembership).where(
                ProjectMembership.project_id == project_id,
                ProjectMembership.user_id == assignee_id,
            )
        )
        if result.scalar_one_or_none() is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Assignee is not a member of this project",
            )

    if task.assignee_id == assignee_id:
        return task  # no-op, don't log

    old_assignee_id = task.assignee_id
    task.assignee_id = assignee_id

    activity = TaskActivityLog(
        task_id=task.id,
        actor_id=actor_id,
        action=ActivityAction.ASSIGNED,
        changes={"assignee_id": {"old": old_assignee_id, "new": assignee_id}},
    )
    session.add(activity)

    await session.flush()
    await session.refresh(task)

    return task


async def soft_delete_task(
    session: AsyncSession,
    *,
    task_id: int,
    project_id: int,
    actor_id: int,
) -> Task:
    """
    Soft-delete a task. Creates a DELETED activity log.
    """
    task = await get_task(session, task_id=task_id, project_id=project_id)

    task.deleted_at = datetime.utcnow()

    activity = TaskActivityLog(
        task_id=task.id,
        actor_id=actor_id,
        action=ActivityAction.DELETED,
        changes={},
    )
    session.add(activity)

    await session.flush()
    await session.refresh(task)

    return task


async def assign_task_to_sprint(
    session: AsyncSession,
    *,
    sprint_id: int | None,
    task_id: int,
    actor_id: int,
    project_id: int,
) -> Task:
    """
    Assign a task to a sprint. Validates the sprint belongs to the project and task belongs to the project
    """
    if sprint_id is not None:
        sprint = await get_sprint(session, sprint_id=sprint_id, project_id=project_id)
        if sprint is None:
            raise SprintNotFound(sprint_id)

    task = await get_task(session, task_id=task_id, project_id=project_id)
    if task is None:
        raise TaskNotFound(task_id)
    if task.sprint_id == sprint_id:
        return task

    activity = TaskActivityLog(
        task_id=task.id,
        actor_id=actor_id,
        action=ActivityAction.MODIFIED,
        changes={"sprint_id": {"old": task.sprint_id, "new": sprint_id}},
    )
    session.add(activity)

    task.sprint_id = sprint_id

    await session.flush()
    await session.refresh(task)

    return task
