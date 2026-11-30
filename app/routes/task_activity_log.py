from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.db_connection import get_async_session
from app.dependencies.membership import require_project_role
from app.schemas.task_activity_log import TaskActivityLogRead
from app.services import task_activity_log_services as svc

activity_router = APIRouter(prefix="/projects", tags=["task_activity"])


@activity_router.get(
    "/{project_id}/tasks/{task_id}/activity",
    dependencies=[Depends(require_project_role())],
    response_model=list[TaskActivityLogRead],
)
async def get_task_activity(
    project_id: int, task_id: int, session: AsyncSession = Depends(get_async_session)
):
    return await svc.list_tasks_activity(
        session, project_id=project_id, task_id=task_id
    )
