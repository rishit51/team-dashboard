from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.membership import ProjectAccessDenied, ProjectRoleRequired
from app.core.exceptions.projects import AlreadyMember, ProjectNotFound
from app.core.exceptions.users import UserNotFound
from app.db.errors import violates_constraint
from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole
from app.db.users import User
from app.schemas.membership import MembershipRead


async def require_membership(
    session: AsyncSession,
    *,
    project_id: int,
    user_id: int,
    required_role: UserRole | None = None,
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
    return membership


async def add_member(
    session: AsyncSession,
    *,
    project_id: int,
    email: str,
    role: UserRole,
) -> ProjectMembership:
    """Adds a user to a project by email. Caller authorization happens upstream."""
    email = email.strip().lower()

    project = await session.get(Project, project_id)
    if project is None:
        raise ProjectNotFound(project_id)

    user = (
        await session.execute(select(User).where(func.lower(User.email) == email))
    ).scalar_one_or_none()
    if user is None:
        raise UserNotFound(email)

    membership = ProjectMembership(project_id=project_id, user_id=user.id, role=role)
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
    session: AsyncSession, *, project_id: int
) -> list[MembershipRead]:
    """List out all the memberships in a project"""
    project = await session.get(Project, project_id)
    if project is None:
        raise ProjectNotFound(project_id=project_id)
    result = await session.execute(
        select(ProjectMembership, User.email, User.name)
        .join(User, User.id == ProjectMembership.user_id)
        .where(ProjectMembership.project_id == project_id)
    )
    return [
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
