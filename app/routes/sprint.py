from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.core.generic_enums import SortOrder
from app.db.db_connection import get_async_session
from app.db.users import User
from app.dependencies.membership import require_project_role
from app.schemas.sprints import SprintCreate, SprintList, SprintRead, SprintUpdate
from app.services import sprint_services as svc
from app.services.sprint_services import SprintOrderBy, SprintStatus

sprint_router = APIRouter(prefix="/projects", tags=["sprints"])


@sprint_router.post(
    "/{project_id}/sprints",
    response_model=SprintRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_project_role(write=True))],
)
async def create_sprint(
    project_id: int,
    payload: SprintCreate,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.create_sprint(
        session,
        project_id=project_id,
        **payload.model_dump(),
    )


@sprint_router.get(
    "/{project_id}/sprints",
    response_model=SprintList,
    dependencies=[Depends(require_project_role())],
)
async def list_sprints(
    project_id: int,
    session: AsyncSession = Depends(get_async_session),
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    sprint_status: Annotated[SprintStatus | None, Query(alias="status")] = None,
    order_by: SprintOrderBy = SprintOrderBy.CREATED_AT,
    order: SortOrder = SortOrder.DESCENDING,
):
    return await svc.get_sprints(
        session,
        project_id=project_id,
        limit=limit,
        offset=offset,
        status=sprint_status,
        order_by=order_by,
        order=order,
    )


@sprint_router.get(
    "/{project_id}/sprints/{sprint_id}",
    response_model=SprintRead,
    dependencies=[Depends(require_project_role())],
)
async def get_sprint(
    project_id: int, sprint_id: int, session: AsyncSession = Depends(get_async_session)
):
    return await svc.get_sprint(session, project_id=project_id, sprint_id=sprint_id)


@sprint_router.patch(
    "/{project_id}/sprints/{sprint_id}",
    response_model=SprintRead,
    dependencies=[Depends(require_project_role(write=True))],
)
async def update_sprint(
    project_id: int,
    sprint_id: int,
    payload: SprintUpdate,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.update_sprint(
        session,
        project_id=project_id,
        sprint_id=sprint_id,
        **payload.model_dump(exclude_unset=True),
    )


@sprint_router.delete(
    "/{project_id}/sprints/{sprint_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_project_role(write=True))],
)
async def delete_sprint(
    project_id: int,
    sprint_id: int,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await svc.delete_sprint(
        session,
        project_id=project_id,
        sprint_id=sprint_id,
        actor_id=user.id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
