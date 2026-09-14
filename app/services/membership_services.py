from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole
from app.db.users import User


async def add_member(
    session: AsyncSession,
    *,
    project_id: int,
    user_id: int,
    role: UserRole,
) -> ProjectMembership:
    """Adds a user to a project with the given role."""
    project = await session.get(Project, project_id)
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )

    existing = await session.execute(
        select(ProjectMembership).where(
            ProjectMembership.project_id == project_id,
            ProjectMembership.user_id == user_id,
        )
    )
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User is already a member of this project",
        )

    membership = ProjectMembership(project_id=project_id, user_id=user_id, role=role)
    session.add(membership)
    await session.flush()
    await session.refresh(membership)
    return membership


async def list_members(
    session: AsyncSession, *, project_id: int
) -> list[tuple[ProjectMembership, str]]:
    """List out all the memberships in a project"""
    project = await session.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")

    result = await session.execute(
        select(ProjectMembership, User.email)
        .join(User, User.id == ProjectMembership.user_id)
        .where(ProjectMembership.project_id == project_id)
    )
    return result.all()
