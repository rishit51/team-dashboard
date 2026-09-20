from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.tasks import TaskNotFound
from app.db.task_activity_log import TaskActivityLog
from app.db.tasks import Task
from app.db.users import User


async def list_tasks_activity(
    session: AsyncSession,
    *,
    project_id: int,
    task_id: int,
    limit: int = 50,
    offset: int = 0,
) -> list[tuple[TaskActivityLog, str]]:
    """
    List all the task activity for a non deleted task
    """

    stmt = (
        select(Task.id)
        .where(Task.id == task_id)
        .where(Task.deleted_at.is_(None))
        .where(Task.project_id == project_id)
    )

    result = await session.execute(stmt)

    task = result.scalar_one_or_none()

    if task is None:
        raise TaskNotFound(task_id=task_id)
    query = (
        select(TaskActivityLog, User.name.label("actor_name"))
        .join(User, User.id == TaskActivityLog.actor_id, isouter=True)
        .where(
            TaskActivityLog.task_id == task_id,
        )
        .order_by(TaskActivityLog.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    result = await session.execute(query)

    return list(result.all())  # type: ignore
