from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.core.generic_enums import SortOrder
from app.db.db_connection import get_async_session
from app.db.tasks import TaskPriority, TaskStatus
from app.db.users import User
from app.dependencies.membership import require_project_role
from app.schemas.tasks import (
    TaskAssign,
    TaskCreate,
    TaskList,
    TaskOrderBy,
    TaskRead,
    TaskSprintAssign,
    TaskUpdate,
)
from app.services import task_services as svc

task_router = APIRouter(
    prefix="/projects",
    tags=["tasks"],
)


@task_router.post(
    "/{project_id}/tasks",
    response_model=TaskRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_project_role(write=True))],
)
async def create_task_endpoint(
    project_id: int,
    payload: TaskCreate,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.create_task(
        session,
        project_id=project_id,
        created_by=user.id,
        **payload.model_dump(),
    )


@task_router.get(
    "/{project_id}/tasks",
    response_model=TaskList,
    dependencies=[Depends(require_project_role())],
)
async def list_tasks_endpoint(
    project_id: int,
    task_status: TaskStatus | None = Query(
        default=None,
        alias="status",
    ),
    priority: TaskPriority | None = None,
    sprint_id: int | None = Query(default=None, gt=0),
    assignee_id: int | None = Query(default=None, gt=0),
    unassigned: bool = False,
    backlog: bool = False,
    overdue: bool = False,
    search: str | None = Query(default=None, max_length=255),
    order_by: TaskOrderBy = TaskOrderBy.CREATED_AT,
    order: SortOrder = SortOrder.DESCENDING,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.list_tasks(
        session,
        project_id=project_id,
        task_status=task_status,
        priority=priority,
        sprint_id=sprint_id,
        assignee_id=assignee_id,
        unassigned=unassigned,
        backlog=backlog,
        overdue=overdue,
        search=search,
        order_by=order_by,
        order=order,
        limit=limit,
        offset=offset,
    )


@task_router.get(
    "/{project_id}/tasks/trash",
    response_model=TaskList,
    dependencies=[Depends(require_project_role())],
)
async def list_trashed_tasks_endpoint(
    project_id: int,
    search: str | None = Query(default=None, max_length=255),
    order_by: TaskOrderBy = TaskOrderBy.DELETED_AT,
    order: SortOrder = SortOrder.DESCENDING,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.list_trashed_tasks(
        session,
        project_id=project_id,
        search=search,
        order_by=order_by,
        order=order,
        limit=limit,
        offset=offset,
    )


@task_router.get(
    "/{project_id}/tasks/{task_id}",
    response_model=TaskRead,
    dependencies=[Depends(require_project_role())],
)
async def get_task_endpoint(
    project_id: int,
    task_id: int,
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.get_task(session, task_id=task_id, project_id=project_id)


@task_router.patch(
    "/{project_id}/tasks/{task_id}",
    response_model=TaskRead,
    dependencies=[Depends(require_project_role(write=True))],
)
async def update_task_endpoint(
    project_id: int,
    task_id: int,
    payload: TaskUpdate,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.update_task(
        session,
        task_id=task_id,
        project_id=project_id,
        actor_id=user.id,
        updates=payload,
    )


@task_router.patch(
    "/{project_id}/tasks/{task_id}/assignee",
    response_model=TaskRead,
    dependencies=[Depends(require_project_role(write=True))],
)
async def assign_task_endpoint(
    project_id: int,
    task_id: int,
    payload: TaskAssign,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.assign_task(
        session,
        task_id=task_id,
        project_id=project_id,
        actor_id=user.id,
        assignee_id=payload.assignee_id,
    )


@task_router.delete(
    "/{project_id}/tasks/{task_id}",
    response_model=TaskRead,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_project_role(write=True))],
)
async def delete_task_endpoint(
    project_id: int,
    task_id: int,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.soft_delete_task(
        session,
        task_id=task_id,
        project_id=project_id,
        actor_id=user.id,
    )


@task_router.post(
    "/{project_id}/tasks/{task_id}/restore",
    response_model=TaskRead,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_project_role(write=True))],
)
async def restore_task_endpoint(
    project_id: int,
    task_id: int,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.restore_task(
        session,
        task_id=task_id,
        project_id=project_id,
        actor_id=user.id,
    )


@task_router.patch(
    "/{project_id}/tasks/{task_id}/sprint/",
    response_model=TaskRead,
    dependencies=[Depends(require_project_role(write=True))],
)
async def assign_sprint_endpoint(
    project_id: int,
    task_id: int,
    payload: TaskSprintAssign,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await svc.assign_task_to_sprint(
        session,
        sprint_id=payload.sprint_id,
        actor_id=user.id,
        task_id=task_id,
        project_id=project_id,
    )
