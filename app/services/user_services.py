from fastapi_users import BaseUserManager
from fastapi_users.schemas import BaseUserUpdate
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.base_exceptions import InvalidOperationError
from app.db.users import User


class InvalidCurrentPasswordError(InvalidOperationError):
    """Raised when the supplied current password fails verification."""

    def __init__(self) -> None:
        super().__init__("Current password is incorrect")


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def search_users(
    session: AsyncSession,
    query: str,
    limit: int = 20,
) -> list[User]:
    cleaned = query.strip()
    if not cleaned:
        return []
    pattern = f"%{_escape_like(cleaned)}%"
    stmt = (
        select(User)
        .where(
            User.is_active.is_(True),
            or_(
                User.name.ilike(pattern, escape="\\"),
                User.email.ilike(pattern, escape="\\"),
            ),
        )
        .order_by(User.name)
        .limit(max(1, min(limit, 100)))
    )

    result = await session.execute(stmt)

    return list(result.scalars().all())


async def change_user_password(
    user_manager: BaseUserManager[User, int],
    user: User,
    *,
    current_password: str,
    new_password: str,
    request=None,
) -> User:
    """Verify the current password and apply the new password via FastAPI Users."""
    verified, _ = user_manager.password_helper.verify_and_update(
        current_password, user.hashed_password
    )
    if not verified:
        raise InvalidCurrentPasswordError()
    return await user_manager.update(
        BaseUserUpdate(password=new_password),
        user,
        safe=True,
        request=request,
    )
