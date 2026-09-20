from app.core.exceptions.projects import ProjectNotFound
from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.db.users import User
from app.dependencies.membership import require_project_role
from app.schemas.project import ProjectCreate, ProjectRead, ProjectUpdate
from app.services.project_services import create_project, list_projects, update_project, get_project

projects_router = APIRouter(prefix="/projects", tags=["projects"])


@projects_router.post(
    "", response_model=ProjectRead, status_code=status.HTTP_201_CREATED
)
async def create_project_endpoint(
    payload: ProjectCreate,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_user),
) -> ProjectRead:
    project = await create_project(
        session,
        name=payload.name,
        description=payload.description,
        creator_id=user.id,
    )

    return ProjectRead.model_validate(project)


@projects_router.get("", response_model=list[ProjectRead])
async def list_projects_endpoint(
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_user),
) -> list[ProjectRead]:
    return [
        ProjectRead.model_validate(s)
        for s in await list_projects(session, user_id=user.id)
    ]


@projects_router.patch(
    "/{project_id}",
    response_model=ProjectRead,
    dependencies=[Depends(require_project_role(UserRole.MANAGER))],
)
async def update_project_endpoint(
    project_id: int,
    payload: ProjectUpdate,
    session: AsyncSession = Depends(get_async_session),
):
    updates = payload.model_dump(exclude_unset=True)
    return await update_project(
        session,
        project_id=project_id,
        updates=updates,
    )


@projects_router.get(
    "/{project_id}",
    response_model=ProjectRead,
    dependencies=[Depends(require_project_role())],
)
async def get_project_endpoint(
    project_id: int,
    session: AsyncSession = Depends(get_async_session),
):
    project =  await get_project(
        session,
        project_id=project_id)

    if project is None:
        raise ProjectNotFound(project_id)

    return ProjectRead.model_validate(project)
