from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi_users import exceptions
from fastapi_users.router.common import ErrorCode, ErrorModel

from app.config.auth.backend import auth_backend
from app.config.auth.user_manager import UserManager, get_user_manager
from app.config.auth.users import current_user, fastapi_users
from app.db.users import User
from app.schemas.user import (
    PasswordChangeRequest,
    UserCreate,
    UserRead,
    UserUpdate,
)
from app.services import user_services as svc

auth_router = APIRouter()

auth_router.include_router(
    fastapi_users.get_auth_router(auth_backend), prefix="/auth", tags=["auth"]
)
auth_router.include_router(
    fastapi_users.get_register_router(UserRead, UserCreate),
    prefix="/auth",
    tags=["auth"],
)

users_router = APIRouter(prefix="/users", tags=["users"])


@users_router.post(
    "/me/password",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={
        status.HTTP_401_UNAUTHORIZED: {
            "description": "Missing token or inactive user.",
        },
        status.HTTP_400_BAD_REQUEST: {
            "model": ErrorModel,
        },
    },
)
async def change_current_user_password(
    request: Request,
    payload: PasswordChangeRequest,
    user: User = Depends(current_user),
    user_manager: UserManager = Depends(get_user_manager),
) -> Response:
    try:
        await svc.change_user_password(
            user_manager,
            user,
            current_password=payload.current_password,
            new_password=payload.new_password,
            request=request,
        )
    except exceptions.InvalidPasswordException as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": ErrorCode.UPDATE_USER_INVALID_PASSWORD,
                "reason": exc.reason,
            },
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


users_router.include_router(
    fastapi_users.get_users_router(UserRead, UserUpdate),
)
