from typing import Any

from fastapi import Depends, Request
from fastapi_users import BaseUserManager, IntegerIDMixin, InvalidPasswordException

from app.config.logging import get_logger
from app.config.settings import Settings, get_settings
from app.db.db_connection import get_user_db
from app.db.users import User
from app.schemas.user import UserCreate

MIN_PASSWORD_LENGTH = 8
logger = get_logger(__name__)


class UserManager(IntegerIDMixin, BaseUserManager[User, int]):
    def __init__(self, user_db, settings: Settings):
        super().__init__(user_db)
        self.reset_password_token_secret = settings.secret.get_secret_value()
        self.verification_token_secret = settings.secret.get_secret_value()

    async def validate_password(
        self, password: str, user: UserCreate | User
    ) -> None:
        if not password or not password.strip():
            raise InvalidPasswordException(reason="Password cannot be blank")
        if len(password) < MIN_PASSWORD_LENGTH:
            raise InvalidPasswordException(
                reason=f"Password should be at least {MIN_PASSWORD_LENGTH} characters"
            )

    async def on_after_register(self, user: User, request: Request | None = None):
        logger.info("user_registered", user_id=user.id)

    async def on_after_update(
        self,
        user: User,
        update_dict: dict[str, Any],
        request: Request | None = None,
    ):
        updated_fields = sorted(
            field for field in update_dict if field != "hashed_password"
        )
        if "hashed_password" in update_dict:
            updated_fields.append("password")
        logger.info("user_updated", user_id=user.id, updated_fields=updated_fields)

    async def on_after_forgot_password(
        self, user: User, token: str, request: Request | None = None
    ):
        logger.info("password_reset_requested", user_id=user.id)

    async def on_after_request_verify(
        self, user: User, token: str, request: Request | None = None
    ):
        logger.info("user_verification_requested", user_id=user.id)


async def get_user_manager(
    user_db=Depends(get_user_db), settings: Settings = Depends(get_settings)
):
    yield UserManager(user_db, settings)
