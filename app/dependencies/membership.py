from collections.abc import Callable

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.roles import ProjectMembership, UserRole
from app.db.users import User
from app.services import membership_services as svc


def require_project_role(
    required_role: UserRole | None = None,
    write: bool = False,
) -> Callable:
    """Validate project membership and, for writes, ensure the project is active."""

    async def check_membership_privilege(
        project_id: int,
        user: User = Depends(current_user),
        session: AsyncSession = Depends(get_async_session),
    ) -> ProjectMembership:
        return await svc.require_membership(
            session,
            project_id=project_id,
            user_id=user.id,
            required_role=required_role,
            write=write,
        )

    return check_membership_privilege
