from datetime import date, datetime, timezone
from enum import Enum

from pydantic import BaseModel
from pydantic import ValidationError as SchemaValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.projects import ProjectNotFound
from app.core.exceptions.tasks import (
    AssigneeNotProjectMember,
    InvalidTaskData,
    TaskNotFound,
)
from app.core.generic_enums import SortOrder
from app.db.project import Project
from app.db.roles import ProjectMembership
from app.db.task_activity_log import ActivityAction, TaskActivityLog
from app.db.tasks import Task, TaskPriority, TaskStatus
from app.schemas.tasks import (
    TaskAssign,
    TaskCreate,
    TaskList,
    TaskListQuery,
    TaskOrderBy,
    TaskRead,
    TaskSprintAssign,
    TaskUpdate,
)
from app.services.sprint_services import get_sprint


def _validate_task_input(schema: type[BaseModel], values: BaseModel | dict) -> dict:
    """Apply the same input contract to HTTP and non-HTTP service callers."""
    if isinstance(values, schema):
        return values.model_dump(exclude_unset=True)
    if isinstance(values, BaseModel):
        raise InvalidTaskData(f"Expected {schema.__name__}, got {type(values).__name__}")
    try:
        return schema.model_validate(values).model_dump(exclude_unset=True)
    except SchemaValidationError as exc:
        detail = "; ".join(
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()
        )
        raise InvalidTaskData(detail) from exc


async def _ensure_project_member(
    session: AsyncSession, *, project_id: int, user_id: int
) -> None:
    """Verify the target user is a member of the project (FOR SHARE on Postgres)."""
    result = await session.execute(
        select(ProjectMembership)
        .where(
            ProjectMembership.project_id == project_id,
            ProjectMembership.user_id == user_id,
        )
        .with_for_update(read=True)
    )
    if result.scalar_one_or_none() is None:
        raise AssigneeNotProjectMember(user_id, project_id)


async def create_task(
    session: AsyncSession,
    *,
    project_id: int,
    created_by: int,
    title: str,
    description: str | None = None,
    status: TaskStatus = TaskStatus.TODO,
    priority: TaskPriority = TaskPriority.MEDIUM,
    assignee_id: int | None = None,
    story_points: int | None = None,
    sprint_id: int | None = None,
    due_date: date | None = None,
) -> Task:
    """
    Create a task and its CREATED activity log in the same transaction.

    Authorization is handled by the route dependency.
    """
    fields = _validate_task_input(
        TaskCreate,
        {
            "title": title,
            "description": description,
            "status": status,
            "priority": priority,
            "assignee_id": assignee_id,
            "story_points": story_points,
            "sprint_id": sprint_id,
            "due_date": due_date,
        },
    )
    project = await session.get(Project, project_id)

    if project is None:
        raise ProjectNotFound(project_id)

    validated_sprint_id = fields.get("sprint_id")
    if validated_sprint_id is not None:
        await get_sprint(
            session,
            sprint_id=validated_sprint_id,
            project_id=project_id,
            for_update=True,
        )

    validated_assignee_id = fields.get("assignee_id")
    if validated_assignee_id is not None:
        await _ensure_project_member(
            session,
            project_id=project_id,
            user_id=validated_assignee_id,
        )

    completed_at = (
        datetime.now(timezone.utc)
        if fields["status"] == TaskStatus.DONE
        else None
    )

    task = Task(
        project_id=project_id,
        **fields,
        completed_at=completed_at,
        created_by=created_by,
    )

    session.add(task)

    await session.flush()

    changes = {
        "title": task.title,
        "status": task.status.value,
        "priority": task.priority.value,
    }
    if task.assignee_id is not None:
        changes["assignee_id"] = task.assignee_id

    activity = TaskActivityLog(
        task_id=task.id,
        actor_id=created_by,
        action=ActivityAction.CREATED,
        changes=changes,
    )

    session.add(activity)

    await session.flush()
    await session.refresh(task)

    return task


TASK_ORDER_BY_COLUMNS = {
    TaskOrderBy.CREATED_AT: Task.created_at,
    TaskOrderBy.UPDATED_AT: Task.updated_at,
    TaskOrderBy.DUE_DATE: Task.due_date,
    TaskOrderBy.PRIORITY: Task.priority,
    TaskOrderBy.STATUS: Task.status,
    TaskOrderBy.TITLE: Task.title,
    TaskOrderBy.DELETED_AT: Task.deleted_at,
}


async def list_tasks(
    session: AsyncSession,
    *,
    project_id: int,
    task_status: TaskStatus | None = None,
    priority: TaskPriority | None = None,
    sprint_id: int | None = None,
    assignee_id: int | None = None,
    unassigned: bool = False,
    backlog: bool = False,
    overdue: bool = False,
    search: str | None = None,
    include_deleted: bool = False,
    only_deleted: bool = False,
    order_by: TaskOrderBy = TaskOrderBy.CREATED_AT,
    order: SortOrder = SortOrder.DESCENDING,
    limit: int = 50,
    offset: int = 0,
) -> TaskList:
    """
    List tasks for a project with filtering, deterministic ordering, and pagination.
    """
    validated = _validate_task_input(
        TaskListQuery,
        {
            "task_status": task_status,
            "priority": priority,
            "sprint_id": sprint_id,
            "assignee_id": assignee_id,
            "unassigned": unassigned,
            "backlog": backlog,
            "overdue": overdue,
            "search": search,
            "include_deleted": include_deleted,
            "only_deleted": only_deleted,
            "order_by": order_by,
            "order": order,
            "limit": limit,
            "offset": offset,
        },
    )
    task_status = validated["task_status"]
    priority = validated["priority"]
    sprint_id = validated["sprint_id"]
    assignee_id = validated["assignee_id"]
    unassigned = validated["unassigned"]
    backlog = validated["backlog"]
    overdue = validated["overdue"]
    search = validated["search"]
    include_deleted = validated["include_deleted"]
    only_deleted = validated["only_deleted"]
    order_by = validated["order_by"]
    order = validated["order"]
    limit = validated["limit"]
    offset = validated["offset"]

    stmt = select(Task).where(Task.project_id == project_id)

    if only_deleted:
        stmt = stmt.where(Task.deleted_at.is_not(None))
    elif not include_deleted:
        stmt = stmt.where(Task.deleted_at.is_(None))

    if task_status is not None:
        stmt = stmt.where(Task.status == task_status)

    if priority is not None:
        stmt = stmt.where(Task.priority == priority)

    if sprint_id is not None:
        stmt = stmt.where(Task.sprint_id == sprint_id)
    elif backlog:
        stmt = stmt.where(Task.sprint_id.is_(None))

    if assignee_id is not None:
        stmt = stmt.where(Task.assignee_id == assignee_id)
    elif unassigned:
        stmt = stmt.where(Task.assignee_id.is_(None))

    if overdue:
        today_utc = datetime.now(timezone.utc).date()
        stmt = stmt.where(
            Task.due_date.is_not(None),
            Task.due_date < today_utc,
            Task.status.not_in((TaskStatus.DONE, TaskStatus.CANCELLED)),
        )

    if search is not None:
        escaped = (
            search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
        pattern = f"%{escaped}%"
        stmt = stmt.where(
            or_(
                Task.title.ilike(pattern, escape="\\"),
                Task.description.ilike(pattern, escape="\\"),
            )
        )

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = (await session.execute(count_stmt)).scalar_one()

    column = TASK_ORDER_BY_COLUMNS[order_by]
    is_nullable = order_by in (TaskOrderBy.DUE_DATE, TaskOrderBy.DELETED_AT)
    if order == SortOrder.DESCENDING:
        ordered_col = column.desc().nulls_last() if is_nullable else column.desc()
        id_tiebreak = Task.id.desc()
    else:
        ordered_col = column.asc().nulls_last() if is_nullable else column.asc()
        id_tiebreak = Task.id.asc()

    stmt = stmt.order_by(ordered_col, id_tiebreak).limit(limit).offset(offset)

    result = await session.execute(stmt)
    tasks = result.scalars().all()

    return TaskList(
        items=[TaskRead.model_validate(task) for task in tasks],
        total=total,
        limit=limit,
        offset=offset,
    )


async def list_trashed_tasks(
    session: AsyncSession,
    *,
    project_id: int,
    search: str | None = None,
    order_by: TaskOrderBy = TaskOrderBy.DELETED_AT,
    order: SortOrder = SortOrder.DESCENDING,
    limit: int = 50,
    offset: int = 0,
) -> TaskList:
    """List soft-deleted tasks in the project's trash."""
    return await list_tasks(
        session,
        project_id=project_id,
        search=search,
        only_deleted=True,
        order_by=order_by,
        order=order,
        limit=limit,
        offset=offset,
    )


async def get_task(
    session: AsyncSession,
    *,
    task_id: int,
    project_id: int,
    include_deleted: bool = False,
    for_update: bool = False,
) -> Task:
    query = select(Task).where(
        Task.id == task_id,
        Task.project_id == project_id,
    )
    if not include_deleted:
        query = query.where(Task.deleted_at.is_(None))
    if for_update:
        query = query.with_for_update()

    result = await session.execute(query)
    task = result.scalar_one_or_none()
    if task is None:
        raise TaskNotFound(task_id)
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
    updates: TaskUpdate,
) -> Task:
    """
    Update supplied fields only. assignee_id is not accepted here — see assign_task().
    """
    if not isinstance(updates, TaskUpdate):
        raise InvalidTaskData("Expected validated TaskUpdate")
    updates = updates.model_dump(exclude_unset=True)
    task = await get_task(
        session, task_id=task_id, project_id=project_id, for_update=True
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
            task.completed_at = datetime.now(timezone.utc)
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
    assignee_id = _validate_task_input(TaskAssign, {"assignee_id": assignee_id})[
        "assignee_id"
    ]
    task = await get_task(
        session, task_id=task_id, project_id=project_id, for_update=True
    )
    if assignee_id is not None:
        await _ensure_project_member(
            session, project_id=project_id, user_id=assignee_id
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
    task = await get_task(
        session, task_id=task_id, project_id=project_id, for_update=True
    )
    task.deleted_at = datetime.now(timezone.utc)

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


async def restore_task(
    session: AsyncSession,
    *,
    task_id: int,
    project_id: int,
    actor_id: int,
) -> Task:
    """
    Restore a soft-deleted task from trash. Creates a MODIFIED activity log.
    """
    task = await get_task(
        session,
        task_id=task_id,
        project_id=project_id,
        include_deleted=True,
        for_update=True,
    )
    if task.deleted_at is None:
        return task

    old_deleted_at = task.deleted_at
    task.deleted_at = None

    activity = TaskActivityLog(
        task_id=task.id,
        actor_id=actor_id,
        action=ActivityAction.MODIFIED,
        changes={"deleted_at": {"old": _serialize(old_deleted_at), "new": None}},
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
    Assign a task to a sprint, validating that both belong to the project.
    """
    sprint_id = _validate_task_input(TaskSprintAssign, {"sprint_id": sprint_id})[
        "sprint_id"
    ]
    if sprint_id is not None:
        await get_sprint(
            session, sprint_id=sprint_id, project_id=project_id, for_update=True
        )

    task = await get_task(
        session, task_id=task_id, project_id=project_id, for_update=True
    )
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
