from collections.abc import AsyncGenerator
from contextlib import AsyncExitStack
from functools import lru_cache
from typing import Any

from fastapi import Depends, Request
from fastapi_users_db_sqlalchemy import SQLAlchemyUserDatabase
from fastapi_users_db_sqlalchemy.access_token import SQLAlchemyAccessTokenDatabase
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.config.settings import get_settings
from app.db.users import AccessToken, User


@lru_cache
def get_async_engine() -> AsyncEngine:
    return create_async_engine(get_settings().async_database_url)


@lru_cache
def get_async_sessionmaker() -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=get_async_engine(),
        autoflush=False,
        expire_on_commit=False,
    )


async def get_async_session(
    request: Request = None,  # type: ignore[assignment]
) -> AsyncGenerator[AsyncSession]:
    """Commit successful requests before sending the response and roll back failures."""
    session_factory = get_async_sessionmaker()
    async with session_factory() as session:
        committed = False
        function_stack = (
            request.scope.get("fastapi_function_astack")
            if request is not None
            else None
        )

        async def finalize_before_response(
            exc_type: type[BaseException] | None,
            exc: BaseException | None,
            tb: Any,
        ) -> bool:
            nonlocal committed
            if exc_type is None:
                try:
                    await session.commit()
                    committed = True
                except Exception:
                    await session.rollback()
                    raise
            else:
                await session.rollback()
            return False

        if isinstance(function_stack, AsyncExitStack):
            function_stack.push_async_exit(finalize_before_response)

        try:
            yield session
            if not committed:
                await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_user_db(session: AsyncSession = Depends(get_async_session)):

    yield SQLAlchemyUserDatabase(session, User)


async def get_access_token_db(session: AsyncSession = Depends(get_async_session)):

    yield SQLAlchemyAccessTokenDatabase(session, AccessToken)
