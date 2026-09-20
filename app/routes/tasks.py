from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.auth.users import current_user
from app.db.db_connection import get_async_session
from app.db.roles import UserRole
from app.db.tasks import TaskPriority, TaskStatus
from app.db.users import User
from app.dependencies.membership import require_project_role
from app.schemas.tasks import (
    TaskAssign,
    TaskCreate,
    TaskRead,
    TaskSprintAssign,
    TaskUpdate,
)
from app.services.task_services import (
    assign_task,
    assign_task_to_sprint,
    create_task,
    get_task,
    list_tasks,
    soft_delete_task,
    update_task,
)

task_router = APIRouter(
    prefix="/projects",
    tags=["tasks"],
)


@task_router.post(
    "/{project_id}/tasks",
    response_model=TaskRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_project_role())],
)
async def create_task_endpoint(
    project_id: int,
    payload: TaskCreate,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await create_task(
        session,
        project_id=project_id,
        created_by=user.id,
        title=payload.title,
        description=payload.description,
        priority=payload.priority,
        story_points=payload.story_points,
        sprint_id=payload.sprint_id,
        due_date=payload.due_date,
    )


@task_router.get(
    "/{project_id}/tasks",
    response_model=list[TaskRead],
    dependencies=[Depends(require_project_role())],
)
async def list_tasks_endpoint(
    project_id: int,
    task_status: TaskStatus | None = Query(
        default=None,
        alias="status",
    ),
    priority: TaskPriority | None = None,
    sprint_id: int | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_async_session),
):
    return await list_tasks(
        session,
        project_id=project_id,
        task_status=task_status,
        priority=priority,
        sprint_id=sprint_id,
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
    task = await get_task(session, task_id=task_id, project_id=project_id)

    if task is None or task.project_id != project_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task does not exist.",
        )

    return task


@task_router.patch(
    "/{project_id}/tasks/{task_id}",
    response_model=TaskRead,
    dependencies=[Depends(require_project_role())],
)
async def update_task_endpoint(
    project_id: int,
    task_id: int,
    payload: TaskUpdate,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    updates = payload.model_dump(exclude_unset=True)
    return await update_task(
        session,
        task_id=task_id,
        project_id=project_id,
        actor_id=user.id,
        updates=updates,
    )


@task_router.patch(
    "/{project_id}/tasks/{task_id}/assignee",
    response_model=TaskRead,
    dependencies=[Depends(require_project_role(UserRole.MANAGER))],
)
async def assign_task_endpoint(
    project_id: int,
    task_id: int,
    payload: TaskAssign,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await assign_task(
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
    dependencies=[Depends(require_project_role(UserRole.MANAGER))],
)
async def delete_task_endpoint(
    project_id: int,
    task_id: int,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await soft_delete_task(
        session,
        task_id=task_id,
        project_id=project_id,
        actor_id=user.id,
    )


@task_router.patch(
    "/{project_id}/tasks/{task_id}/sprint/",
    response_model=TaskRead,
    dependencies=[Depends(require_project_role(UserRole.MANAGER))],
)
async def assign_sprint_endpoint(
    project_id: int,
    task_id: int,
    payload: TaskSprintAssign,
    user: User = Depends(current_user),
    session: AsyncSession = Depends(get_async_session),
):
    return await assign_task_to_sprint(
        session,
        sprint_id=payload.sprint_id,
        actor_id=user.id,
        task_id=task_id,
        project_id=project_id,
    )
