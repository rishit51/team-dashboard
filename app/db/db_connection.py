from collections.abc import AsyncGenerator

from fastapi import Depends
from fastapi_users_db_sqlalchemy import SQLAlchemyUserDatabase
from fastapi_users_db_sqlalchemy.access_token import SQLAlchemyAccessTokenDatabase
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config.settings import get_settings
from app.db.users import AccessToken, User

async_engine = create_async_engine(get_settings().async_database_url)

async_session = async_sessionmaker(bind=async_engine, autoflush=False)


async def get_async_session() -> AsyncGenerator[AsyncSession]:
    """Commit successful requests and roll back failed operations."""
    async with async_session() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_user_db(session: AsyncSession = Depends(get_async_session)):

    yield SQLAlchemyUserDatabase(session, User)


async def get_access_token_db(session: AsyncSession = Depends(get_async_session)):

    yield SQLAlchemyAccessTokenDatabase(session, AccessToken)
