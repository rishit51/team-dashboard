from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.generic_enums import SortOrder
from app.db.db_connection import get_async_session
from app.dependencies.membership import require_project_role
from app.schemas.task_activity_log import TaskActivityLogList
from app.services import task_activity_log_services as svc

activity_router = APIRouter(prefix="/projects", tags=["task_activity"])


@activity_router.get(
    "/{project_id}/tasks/{task_id}/activity",
    dependencies=[Depends(require_project_role())],
    response_model=TaskActivityLogList,
)
async def get_task_activity(
    project_id: int,
    task_id: int,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    order: SortOrder = SortOrder.DESCENDING,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.list_tasks_activity(
        session,
        project_id=project_id,
        task_id=task_id,
        limit=limit,
        offset=offset,
        order=order,
    )
