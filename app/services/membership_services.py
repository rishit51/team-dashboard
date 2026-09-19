from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.projects import AlreadyMember, ProjectNotFound
from app.core.exceptions.users import UserNotFound
from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole
from app.db.users import User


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
    except IntegrityError:
        raise AlreadyMember(project.name, user.email)

    return membership


async def list_members(
    session: AsyncSession, *, project_id: int
) -> list[tuple[ProjectMembership, str, str]]:
    """List out all the memberships in a project"""
    project = await session.get(Project, project_id)
    if project is None:
        raise ProjectNotFound(project_id=project_id)
    result = await session.execute(
        select(ProjectMembership, User.email, User.name)
        .join(User, User.id == ProjectMembership.user_id)
        .where(ProjectMembership.project_id == project_id)
    )
    return result.all()
