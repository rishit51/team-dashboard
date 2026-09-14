from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.dependencies.membership import require_project_role
from app.schemas.membership import MembershipCreate, MembershipRead
from app.services.membership_services import add_member, list_members

membership_router = APIRouter(prefix="/projects", tags=["memberships"])


@membership_router.post(
    "/{project_id}/members",
    response_model=MembershipCreate,
    status_code=status.HTTP_201_CREATED,
    dependencies=[
        Depends(require_project_role(UserRole.MANAGER)),
    ],
)
async def add_member_endpoint(
    project_id: int,
    payload: MembershipCreate,
    session: AsyncSession = Depends(get_async_session),
):
    try:
        member = await add_member(
            session,
            project_id=project_id,
            user_id=payload.user_id,
            role=payload.role,
        )

        return member

    except IntegrityError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid user or project, or membership already exists.",
        )


@membership_router.get(
    "/{project_id}/members",
    response_model=list[MembershipRead],
    dependencies=[
        Depends(require_project_role()),
    ],
)
async def get_memberships(
    project_id: int,
    session: AsyncSession = Depends(get_async_session),
):
    memberships = await list_members(
        session,
        project_id=project_id,
    )

    return [
        MembershipRead(
            id=membership.id,
            project_id=membership.project_id,
            user_id=membership.user_id,
            email=email,
            role=membership.role,
        )
        for membership, email in memberships
    ]
