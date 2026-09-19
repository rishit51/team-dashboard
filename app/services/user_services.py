from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.users import User


async def search_users(
    session: AsyncSession,
    query: str,
    limit: int = 20,
) -> list[User]:
    stmt = (
        select(User)
        .where(
            or_(
                User.name.ilike(f"%{query}%"),
                User.email.ilike(f"%{query}%"),
            )
        )
        .order_by(User.name)
        .limit(limit)
    )

    result = await session.execute(stmt)

    return list(result.scalars().all())
