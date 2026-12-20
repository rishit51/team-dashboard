from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.users import User
from app.dependencies.membership import require_project_role
from app.schemas.project import ProjectCreate, ProjectList, ProjectRead, ProjectUpdate
from app.services import project_services as svc

projects_router = APIRouter(prefix="/projects", tags=["projects"])


@projects_router.post(
    "",
    response_model=ProjectRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_project_endpoint(
    payload: ProjectCreate,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_user),
):
    return await svc.create_project(
        session,
        creator_id=user.id,
        **payload.model_dump(),
    )


@projects_router.get("", response_model=ProjectList)
async def list_projects_endpoint(
    archived: bool | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_user),
):
    return await svc.list_projects(
        session,
        user_id=user.id,
        archived=archived,
        limit=limit,
        offset=offset,
    )


@projects_router.patch(
    "/{project_id}",
    response_model=ProjectRead,
    dependencies=[Depends(require_project_role(write=True))],
)
async def update_project_endpoint(
    project_id: int,
    payload: ProjectUpdate,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.update_project(
        session,
        project_id=project_id,
        updates=payload.model_dump(exclude_unset=True),
    )


@projects_router.post(
    "/{project_id}/archive",
    response_model=ProjectRead,
    dependencies=[Depends(require_project_role(write=True))],
)
async def archive_project_endpoint(
    project_id: int,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.archive_project(session, project_id=project_id)


@projects_router.post(
    "/{project_id}/restore",
    response_model=ProjectRead,
    dependencies=[Depends(require_project_role())],
)
async def restore_project_endpoint(
    project_id: int,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.restore_project(session, project_id=project_id)


@projects_router.get(
    "/{project_id}",
    response_model=ProjectRead,
    dependencies=[Depends(require_project_role())],
)
async def get_project_endpoint(
    project_id: int,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.get_project(session, project_id=project_id)
