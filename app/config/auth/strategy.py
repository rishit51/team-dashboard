from fastapi import Depends
from fastapi_users.authentication.strategy.db import (
    AccessTokenDatabase,
    DatabaseStrategy,
)

from app.config.settings import Settings, get_settings
from app.db.db_connection import get_access_token_db
from app.db.users import AccessToken


def get_database_strategy(
    access_token_db: AccessTokenDatabase[AccessToken] = Depends(get_access_token_db),
    settings: Settings = Depends(get_settings),
):
    return DatabaseStrategy(
        access_token_db, lifetime_seconds=settings.access_token_lifetime_seconds
    )
