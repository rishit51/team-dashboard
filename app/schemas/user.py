from fastapi_users import schemas
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.base_exceptions import InvalidOperationError


class UserRead(schemas.BaseUser[int]):
    name: str = Field(...)


class UserCreate(schemas.BaseUserCreate):
    is_active: bool = Field(default=True, exclude=True)
    is_superuser: bool = Field(default=False, exclude=True)
    is_verified: bool = Field(default=False, exclude=True)
    name: str = Field(min_length=1, max_length=200)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class UserUpdate(schemas.BaseUserUpdate):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    def create_update_dict(self):
        # FastAPI Users uses this for self-service PATCH and a separate
        # create_update_dict_superuser method for administrator updates.
        if self.password is not None:
            raise InvalidOperationError("Use POST /users/me/password to change your password")
        return super().create_update_dict()

    @field_validator("name", "email", "password")
    @classmethod
    def reject_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("cannot be null")
        return value


class PasswordChangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=1)
