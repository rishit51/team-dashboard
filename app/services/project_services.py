from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.projects import ProjectExists, ProjectNotFound
from app.db.errors import violates_constraint
from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole


async def create_project(
    session: AsyncSession, *, name: str, description: str, creator_id: int
) -> Project:
    """Creates a project and makes the creator its Manager in one transaction."""
    project = Project(name=name, description=description)
    session.add(project)
    try:
        await session.flush()
        await session.refresh(project)
    except IntegrityError as exc:
        if violates_constraint(exc, "projects_name_key"):
            raise ProjectExists(project_name=name) from exc
        raise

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


async def get_project(session: AsyncSession, *, project_id: int) -> Project:
    stmt = select(Project).where(Project.id == project_id)
    result = await session.execute(stmt)
    project = result.scalar_one_or_none()
    if project is None:
        raise ProjectNotFound(project_id)
    return project


async def update_project(
    session: AsyncSession,
    *,
    project_id: int,
    updates: dict,
) -> Project:
    """
    Update supplied fields only.
    """
    project = await get_project(session, project_id=project_id)

    for field, new_value in updates.items():
        old_value = getattr(project, field)
        if old_value != new_value:
            setattr(project, field, new_value)
    name = project.name
    try:
        await session.flush()
    except IntegrityError as exc:
        if violates_constraint(exc, "projects_name_key"):
            raise ProjectExists(name) from exc
        raise
    await session.refresh(project)

    return project
