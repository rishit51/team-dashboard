from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.users import User
from app.dependencies.membership import require_project_role
from app.schemas.membership import (
    MembershipCreate,
    MembershipList,
    MembershipRecord,
    MembershipUpdate,
)
from app.services import membership_services as svc

membership_router = APIRouter(prefix="/projects", tags=["memberships"])


@membership_router.post(
    "/{project_id}/members",
    response_model=MembershipRecord,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_project_role(write=True))],
)
async def add_member_endpoint(
    project_id: int,
    payload: MembershipCreate,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.add_member(
        session,
        project_id=project_id,
        **payload.model_dump(),
    )


@membership_router.get(
    "/{project_id}/members",
    response_model=MembershipList,
    dependencies=[Depends(require_project_role())],
)
async def get_memberships(
    project_id: int,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.list_members(
        session, project_id=project_id, limit=limit, offset=offset
    )


@membership_router.patch(
    "/{project_id}/members/{user_id}",
    response_model=MembershipRecord,
    dependencies=[Depends(require_project_role(write=True))],
)
async def update_member_role_endpoint(
    project_id: int,
    user_id: int,
    payload: MembershipUpdate,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.update_member_role(
        session,
        project_id=project_id,
        user_id=user_id,
        role=payload.role,
    )


@membership_router.delete(
    "/{project_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_project_role(write=True))],
)
async def remove_member_endpoint(
    project_id: int,
    user_id: int,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await svc.remove_member(
        session,
        project_id=project_id,
        user_id=user_id,
        actor_id=user.id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
