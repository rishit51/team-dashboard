import os
from collections.abc import AsyncGenerator, Generator

from dotenv import load_dotenv
from fastapi import Depends
from fastapi_users_db_sqlalchemy import SQLAlchemyUserDatabase
from fastapi_users_db_sqlalchemy.access_token import SQLAlchemyAccessTokenDatabase
from sqlalchemy import create_engine
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session, sessionmaker

from app.db.users import AccessToken, User

load_dotenv()

# Dev database configuration matching docker-compose.yml (dev-db: port 8050)
POSTGRES_USER = os.environ.get("POSTGRES_USER", "postgres")
POSTGRES_PASSWORD = os.environ.get("POSTGRES_PASSWORD", "postgres")
POSTGRES_DB = os.environ.get("POSTGRES_DB", "inventory")
DEFAULT_DEV_DATABASE = f"postgresql+psycopg2://{POSTGRES_USER}:{POSTGRES_PASSWORD}@127.0.0.1:8050/{POSTGRES_DB}"

DEV_DATABASE = os.environ.get("DEV_DATABASE", DEFAULT_DEV_DATABASE)
DEFAULT_ASYNC_DEV_DATABASE = f"postgresql+asyncpg://{POSTGRES_USER}:{POSTGRES_PASSWORD}@127.0.0.1:8050/{POSTGRES_DB}"

engine = create_engine(DEV_DATABASE)

SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)


def get_db() -> Generator[Session]:

    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# Backward compatibility alias
get_db_session = get_db


async_engine = create_async_engine(DEFAULT_ASYNC_DEV_DATABASE)

async_session = async_sessionmaker(
    bind=async_engine, class_=AsyncSession, autocommit=False, autoflush=False
)


async def get_async_session() -> AsyncGenerator[AsyncSession]:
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
