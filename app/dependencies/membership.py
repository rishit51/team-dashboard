from collections.abc import Callable

from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.roles import ProjectMembership, UserRole
from app.db.users import User


def require_project_role(
    required_role: UserRole | None = None,
) -> Callable:
    async def check_membership_privilege(
        project_id: int,
        user: User = Depends(current_user),
        session: AsyncSession = Depends(get_async_session),
    ) -> ProjectMembership:
        result = await session.execute(
            select(ProjectMembership).where(
                ProjectMembership.project_id == project_id,
                ProjectMembership.user_id == user.id,
            )
        )

        membership = result.scalar_one_or_none()

        if membership is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to this project",
            )

        if required_role is not None and membership.role != required_role:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have the required role",
            )

        return membership

    return check_membership_privilege
