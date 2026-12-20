from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.users import User
from app.dependencies.membership import require_project_role
from app.schemas.comments import CommentCreate, CommentList, CommentRecord, CommentUpdate
from app.services import comment_services as svc

comment_router = APIRouter(
    prefix="/projects/{project_id}/tasks/{task_id}/comments",
    tags=["comments"],
)


@comment_router.post(
    "",
    response_model=CommentRecord,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_project_role(write=True))],
)
async def create_comment(
    project_id: int,
    task_id: int,
    payload: CommentCreate,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.create_comment(
        session,
        project_id=project_id,
        task_id=task_id,
        author_id=user.id,
        **payload.model_dump(),
    )


@comment_router.get(
    "",
    response_model=CommentList,
    dependencies=[Depends(require_project_role())],
)
async def list_comments(
    project_id: int,
    task_id: int,
    parent_id: int | None = Query(default=None, gt=0),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.list_comments(
        session,
        project_id=project_id,
        task_id=task_id,
        parent_id=parent_id,
        limit=limit,
        offset=offset,
    )


@comment_router.patch(
    "/{comment_id}",
    response_model=CommentRecord,
    dependencies=[Depends(require_project_role(write=True))],
)
async def update_comment(
    project_id: int,
    task_id: int,
    comment_id: int,
    payload: CommentUpdate,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.update_comment(
        session,
        project_id=project_id,
        task_id=task_id,
        comment_id=comment_id,
        actor_id=user.id,
        **payload.model_dump(),
    )


@comment_router.delete(
    "/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_project_role(write=True))],
)
async def delete_comment(
    project_id: int,
    task_id: int,
    comment_id: int,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await svc.delete_comment(
        session,
        project_id=project_id,
        task_id=task_id,
        comment_id=comment_id,
        actor_id=user.id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
