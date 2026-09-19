from fastapi_users import schemas
from pydantic import Field


class UserRead(schemas.BaseUser[int]):
    name: str = Field(...)


class UserCreate(schemas.BaseUserCreate):
    is_active: bool = Field(default=True, exclude=True)
    is_superuser: bool = Field(default=False, exclude=True)
    is_verified: bool = Field(default=False, exclude=True)
    name: str = Field(...)


class UserUpdate(schemas.BaseUserUpdate):
    pass
