from fastapi import APIRouter

from app.config.auth.backend import auth_backend
from app.config.auth.users import fastapi_users
from app.schemas.user import UserCreate, UserRead

auth_router = APIRouter()

auth_router.include_router(
    fastapi_users.get_auth_router(auth_backend), prefix="/auth", tags=["auth"]
)
auth_router.include_router(
    fastapi_users.get_register_router(UserRead, UserCreate),
    prefix="/auth",
    tags=["auth"],
)
