from datetime import datetime

from pydantic import BaseModel
from pydantic import ValidationError as SchemaValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.membership import (
    InvalidMembershipData,
    MemberNotFound,
    ProjectAccessDenied,
    ProjectRoleRequired,
)
from app.core.exceptions.projects import (
    AlreadyMember,
    ProjectArchived,
    ProjectNotFound,
)
from app.core.exceptions.users import UserNotFound
from app.db.errors import violates_constraint
from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole
from app.db.task_activity_log import ActivityAction, TaskActivityLog
from app.db.tasks import Task, TaskStatus
from app.db.users import User
from app.schemas.membership import (
    MembershipCreate,
    MembershipList,
    MembershipRead,
    MembershipUpdate,
)


def _validate_membership(schema: type[BaseModel], values: dict) -> dict:
    """Validate membership inputs identically for HTTP and direct callers."""
    try:
        return schema.model_validate(values).model_dump()
    except SchemaValidationError as exc:
        detail = "; ".join(
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()
        )
        raise InvalidMembershipData(detail) from exc


async def _check_active_project(session: AsyncSession, project_id: int) -> Project:
    project = await session.get(Project, project_id)
    if project is None:
        raise ProjectNotFound(project_id)
    if isinstance(getattr(project, "archived_at", None), datetime):
        raise ProjectArchived(project_id)
    return project


async def _lock_active_project(session: AsyncSession, project_id: int) -> Project:
    project = (
        await session.execute(
            select(Project)
            .where(Project.id == project_id)
            .execution_options(populate_existing=True)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if project is None:
        raise ProjectNotFound(project_id)
    if isinstance(getattr(project, "archived_at", None), datetime):
        raise ProjectArchived(project_id)
    return project


async def require_membership(
    session: AsyncSession,
    *,
    project_id: int,
    user_id: int,
    required_role: UserRole | None = None,
    write: bool = False,
) -> ProjectMembership:
    result = await session.execute(
        select(ProjectMembership).where(
            ProjectMembership.project_id == project_id,
            ProjectMembership.user_id == user_id,
        )
    )
    membership = result.scalar_one_or_none()
    if membership is None:
        raise ProjectAccessDenied(project_id)
    if required_role is not None and membership.role != required_role:
        raise ProjectRoleRequired(project_id)
    if write:
        await _check_active_project(session, project_id)
    return membership


async def add_member(
    session: AsyncSession,
    *,
    project_id: int,
    email: str,
    role: UserRole,
    actor_id: int | None = None,
) -> ProjectMembership:
    """Adds a user to a project by email."""
    fields = _validate_membership(MembershipCreate, {"email": email, "role": role})
    normalized_email = fields["email"].lower()
    validated_role = fields["role"]

    if actor_id is not None:
        await require_membership(
            session, project_id=project_id, user_id=actor_id, write=True
        )

    project = await _check_active_project(session, project_id)

    user = (
        await session.execute(
            select(User).where(func.lower(User.email) == normalized_email)
        )
    ).scalar_one_or_none()
    if user is None:
        raise UserNotFound(normalized_email)

    membership = ProjectMembership(
        project_id=project_id, user_id=user.id, role=validated_role
    )
    try:
        async with (
            session.begin_nested()
        ):  # savepoint, so the outer transaction survives
            session.add(membership)
            await session.flush()
    except IntegrityError as exc:
        if violates_constraint(exc, "uq_user_project_membership"):
            raise AlreadyMember(project.name, user.email) from exc
        raise

    return membership


async def list_members(
    session: AsyncSession,
    *,
    project_id: int,
    limit: int = 50,
    offset: int = 0,
    actor_id: int | None = None,
) -> MembershipList:
    """List paginated memberships in a project with deterministic ordering."""
    if limit < 1 or limit > 100:
        raise InvalidMembershipData("limit must be between 1 and 100")
    if offset < 0:
        raise InvalidMembershipData("offset must be greater than or equal to 0")
    if actor_id is not None:
        await require_membership(session, project_id=project_id, user_id=actor_id)

    project = (
        await session.execute(select(Project).where(Project.id == project_id))
    ).scalar_one_or_none()
    if project is None:
        raise ProjectNotFound(project_id=project_id)

    total = (
        await session.execute(
            select(func.count())
            .select_from(ProjectMembership)
            .where(ProjectMembership.project_id == project_id)
        )
    ).scalar_one()

    result = await session.execute(
        select(ProjectMembership, User.email, User.name)
        .join(User, User.id == ProjectMembership.user_id)
        .where(ProjectMembership.project_id == project_id)
        .order_by(ProjectMembership.id.asc())
        .limit(limit)
        .offset(offset)
    )
    items = [
        MembershipRead(
            id=membership.id,
            project_id=membership.project_id,
            user_id=membership.user_id,
            email=email,
            name=name,
            role=membership.role,
        )
        for membership, email, name in result.all()
    ]
    return MembershipList(items=items, total=total, limit=limit, offset=offset)


async def update_member_role(
    session: AsyncSession,
    *,
    project_id: int,
    user_id: int,
    role: UserRole,
    actor_id: int | None = None,
) -> ProjectMembership:
    """Update an existing project member's role."""
    fields = _validate_membership(MembershipUpdate, {"role": role})
    if actor_id is not None:
        await require_membership(
            session, project_id=project_id, user_id=actor_id, write=True
        )

    await _lock_active_project(session, project_id)

    membership = (
        await session.execute(
            select(ProjectMembership)
            .where(
                ProjectMembership.project_id == project_id,
                ProjectMembership.user_id == user_id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if membership is None:
        raise MemberNotFound(project_id, user_id)

    if membership.role != fields["role"]:
        membership.role = fields["role"]
        await session.flush()
        await session.refresh(membership)

    return membership


async def remove_member(
    session: AsyncSession,
    *,
    project_id: int,
    user_id: int,
    actor_id: int,
) -> None:
    """Remove a member and unassign their outstanding tasks with activity logs."""
    await require_membership(
        session, project_id=project_id, user_id=actor_id, write=True
    )
    await _lock_active_project(session, project_id)

    membership = (
        await session.execute(
            select(ProjectMembership)
            .where(
                ProjectMembership.project_id == project_id,
                ProjectMembership.user_id == user_id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if membership is None:
        raise MemberNotFound(project_id, user_id)

    outstanding_tasks = (
        (
            await session.execute(
                select(Task)
                .where(
                    Task.project_id == project_id,
                    Task.assignee_id == user_id,
                    Task.deleted_at.is_(None),
                    Task.status.not_in((TaskStatus.DONE, TaskStatus.CANCELLED)),
                )
                .order_by(Task.id.asc())
                .with_for_update()
            )
        )
        .scalars()
        .all()
    )
    for task in outstanding_tasks:
        old_assignee_id = task.assignee_id
        task.assignee_id = None
        session.add(
            TaskActivityLog(
                task_id=task.id,
                actor_id=actor_id,
                action=ActivityAction.ASSIGNED,
                changes={"assignee_id": {"old": old_assignee_id, "new": None}},
            )
        )

    await session.delete(membership)
    await session.flush()
