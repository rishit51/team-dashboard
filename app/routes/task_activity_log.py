from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.db_connection import get_async_session
from app.dependencies.membership import require_project_role
from app.schemas.task_activity_log import TaskActivityLogRead
from app.services.task_activity_log_services import list_tasks_activity

activity_router = APIRouter(prefix="/projects", tags=["task_activity"])


@activity_router.get(
    "/{project_id}/tasks/{task_id}/activity",
    dependencies=[Depends(require_project_role())],
    response_model=list[TaskActivityLogRead],
)
async def get_task_activity(
    project_id: int, task_id: int, session: AsyncSession = Depends(get_async_session)
):
    tasks = await list_tasks_activity(session, project_id=project_id, task_id=task_id)

    return [
        TaskActivityLogRead(
            id=activity.id,
            task_id=activity.task_id,
            actor_name=actor_name,
            action=activity.action,
            changes=activity.changes,
            created_at=activity.created_at,
        )
        for activity, actor_name in tasks
    ]
