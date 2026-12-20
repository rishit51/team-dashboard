from pydantic import ValidationError as SchemaValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.tasks import InvalidTaskData
from app.core.generic_enums import SortOrder
from app.db.task_activity_log import TaskActivityLog
from app.db.users import User
from app.schemas.task_activity_log import (
    TaskActivityListQuery,
    TaskActivityLogList,
    TaskActivityLogRead,
)
from app.services.task_services import get_task


async def list_tasks_activity(
    session: AsyncSession,
    *,
    project_id: int,
    task_id: int,
    limit: int = 50,
    offset: int = 0,
    order: SortOrder = SortOrder.DESCENDING,
) -> TaskActivityLogList:
    """
    List paginated task activity for a task (including soft-deleted tasks).
    """
    try:
        validated = TaskActivityListQuery.model_validate(
            {"limit": limit, "offset": offset, "order": order}
        )
    except SchemaValidationError as exc:
        detail = "; ".join(
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()
        )
        raise InvalidTaskData(detail) from exc

    await get_task(
        session, task_id=task_id, project_id=project_id, include_deleted=True
    )

    total_stmt = (
        select(func.count())
        .select_from(TaskActivityLog)
        .where(TaskActivityLog.task_id == task_id)
    )
    total = (await session.execute(total_stmt)).scalar_one()

    if validated.order == SortOrder.ASCENDING:
        order_clauses = (TaskActivityLog.created_at.asc(), TaskActivityLog.id.asc())
    else:
        order_clauses = (TaskActivityLog.created_at.desc(), TaskActivityLog.id.desc())

    query = (
        select(TaskActivityLog, User.name.label("actor_name"))
        .join(User, User.id == TaskActivityLog.actor_id, isouter=True)
        .where(TaskActivityLog.task_id == task_id)
        .order_by(*order_clauses)
        .limit(validated.limit)
        .offset(validated.offset)
    )
    result = await session.execute(query)

    items = [
        TaskActivityLogRead(
            id=activity.id,
            task_id=activity.task_id,
            actor_name=actor_name,
            action=activity.action,
            changes=activity.changes,
            created_at=activity.created_at,
        )
        for activity, actor_name in result.all()
    ]

    return TaskActivityLogList(
        items=items,
        total=total,
        limit=validated.limit,
        offset=validated.offset,
    )
