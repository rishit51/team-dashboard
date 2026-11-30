from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.dependencies.membership import require_project_role
from app.schemas.membership import MembershipCreate, MembershipRead, MembershipRecord
from app.services import membership_services as svc

membership_router = APIRouter(prefix="/projects", tags=["memberships"])


@membership_router.post(
    "/{project_id}/members",
    response_model=MembershipRecord,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_project_role(UserRole.MANAGER))],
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
    response_model=list[MembershipRead],
    dependencies=[Depends(require_project_role())],
)
async def get_memberships(
    project_id: int,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.list_members(session, project_id=project_id)
