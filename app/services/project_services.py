from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole


async def create_project(
    session: AsyncSession, *, name: str, description: str, creator_id: int
) -> Project:
    """Creates a project and makes the creator its Manager in one transaction."""
    project = Project(name=name, description=description)
    session.add(project)
    await session.flush()
    membership = ProjectMembership(
        user_id=creator_id, project_id=project.id, role=UserRole.MANAGER
    )
    session.add(membership)
    await session.refresh(project)
    return project


async def list_projects(session: AsyncSession, *, user_id: int) -> list[Project]:
    """Returns all the projects that a user has access to"""
    stmt = (
        select(Project)
        .join(ProjectMembership, ProjectMembership.project_id == Project.id)
        .where(ProjectMembership.user_id == user_id)
    )

    result = await session.execute(stmt)

    return list(result.scalars().all())
