from fastapi import Depends, Request
from fastapi_users import BaseUserManager, IntegerIDMixin

from app.config.settings import Settings, get_settings
from app.db.db_connection import get_user_db
from app.db.users import User


class UserManager(IntegerIDMixin, BaseUserManager[User, int]):
    def __init__(self, user_db, settings: Settings):
        super().__init__(user_db)
        self.reset_password_token_secret = settings.secret.get_secret_value()
        self.verification_token_secret = settings.secret.get_secret_value()

    async def on_after_register(self, user: User, request: Request | None = None):
        print(f"User {user.id} has registered.")

    async def on_after_forgot_password(
        self, user: User, token: str, request: Request | None = None
    ):
        print(f"User {user.id} has forgot their password. Reset token: {token}")

    async def on_after_request_verify(
        self, user: User, token: str, request: Request | None = None
    ):
        print(f"Verification requested for user {user.id}. Verification token: {token}")


async def get_user_manager(
    user_db=Depends(get_user_db), settings: Settings = Depends(get_settings)
):
    yield UserManager(user_db, settings)
