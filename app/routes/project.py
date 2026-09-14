from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.users import User
from app.schemas.project import ProjectCreate, ProjectRead
from app.services.project_services import create_project, list_projects

projects_router = APIRouter(prefix="/projects", tags=["projects"])


@projects_router.post(
    "", response_model=ProjectRead, status_code=status.HTTP_201_CREATED
)
async def create_project_endpoint(
    payload: ProjectCreate,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_user),
) -> ProjectRead:
    try:
        project = await create_project(
            session,
            name=payload.name,
            description=payload.description,
            creator_id=user.id,
        )
    except IntegrityError:
        # Project.name is unique. Don't leak the raw DB error to the client.
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A project named '{payload.name}' already exists.",
        )
    return project


@projects_router.get("", response_model=list[ProjectRead])
async def list_projects_endpoint(
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_user),
) -> list[ProjectRead]:
    return await list_projects(session, user_id=user.id)
