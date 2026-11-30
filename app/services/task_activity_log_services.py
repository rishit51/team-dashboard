from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.task_activity_log import TaskActivityLog
from app.db.users import User
from app.schemas.task_activity_log import TaskActivityLogRead
from app.services.task_services import get_task


async def list_tasks_activity(
    session: AsyncSession,
    *,
    project_id: int,
    task_id: int,
    limit: int = 50,
    offset: int = 0,
) -> list[TaskActivityLogRead]:
    """
    List all the task activity for a non deleted task
    """

    await get_task(session, task_id=task_id, project_id=project_id)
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

    return [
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
