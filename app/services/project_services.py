from datetime import datetime, timezone

from pydantic import BaseModel
from pydantic import ValidationError as SchemaValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.projects import (
    InvalidProjectData,
    ProjectArchived,
    ProjectExists,
    ProjectNotArchived,
    ProjectNotFound,
)
from app.db.errors import violates_constraint
from app.db.project import Project
from app.db.roles import ProjectMembership, UserRole
from app.schemas.project import ProjectCreate, ProjectList, ProjectRead, ProjectUpdate
from app.services.membership_services import require_membership


def _validate_project_input(
    schema: type[BaseModel], values: dict, *, exclude_unset: bool = False
) -> dict:
    """Validate project payloads identically for HTTP and direct service callers."""
    try:
        return schema.model_validate(values).model_dump(exclude_unset=exclude_unset)
    except SchemaValidationError as exc:
        detail = "; ".join(
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()
        )
        raise InvalidProjectData(detail) from exc


async def _get_project_for_update(session: AsyncSession, *, project_id: int) -> Project:
    stmt = (
        select(Project)
        .where(Project.id == project_id)
        .execution_options(populate_existing=True)
        .with_for_update()
    )
    project = (await session.execute(stmt)).scalar_one_or_none()
    if project is None:
        raise ProjectNotFound(project_id)
    return project


async def create_project(
    session: AsyncSession, *, name: str, description: str = "", creator_id: int
) -> Project:
    """Creates a project and makes the creator its Manager in one transaction."""
    fields = _validate_project_input(
        ProjectCreate, {"name": name, "description": description}
    )
    project = Project(**fields)
    session.add(project)
    try:
        await session.flush()
        await session.refresh(project)
    except IntegrityError as exc:
        if violates_constraint(exc, "projects_name_key"):
            raise ProjectExists(project_name=fields["name"]) from exc
        raise

    membership = ProjectMembership(
        user_id=creator_id, project_id=project.id, role=UserRole.MANAGER
    )
    session.add(membership)
    await session.flush()
    await session.refresh(project)
    return project


async def list_projects(
    session: AsyncSession,
    *,
    user_id: int,
    archived: bool | None = None,
    limit: int = 50,
    offset: int = 0,
) -> ProjectList:
    """Returns paginated projects that a user has access to, deterministically ordered."""
    if limit < 1 or limit > 100:
        raise InvalidProjectData("limit must be between 1 and 100")
    if offset < 0:
        raise InvalidProjectData("offset must be greater than or equal to 0")

    stmt = (
        select(Project)
        .join(ProjectMembership, ProjectMembership.project_id == Project.id)
        .where(ProjectMembership.user_id == user_id)
    )
    if archived is not None:
        archived_col = Project.archived_at
        stmt = stmt.where(
            archived_col.is_not(None) if archived else archived_col.is_(None)
        )

    total = (
        await session.execute(select(func.count()).select_from(stmt.subquery()))
    ).scalar_one()

    rows = (
        (
            await session.execute(
                stmt.order_by(Project.created_at.desc(), Project.id.desc())
                .limit(limit)
                .offset(offset)
            )
        )
        .scalars()
        .all()
    )
    return ProjectList(
        items=[ProjectRead.model_validate(project) for project in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


async def get_project(
    session: AsyncSession, *, project_id: int, actor_id: int | None = None
) -> Project:
    if actor_id is not None:
        await require_membership(session, project_id=project_id, user_id=actor_id)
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
    actor_id: int | None = None,
) -> Project:
    """Update supplied fields on an active project."""
    validated_updates = _validate_project_input(
        ProjectUpdate, updates, exclude_unset=True
    )
    if actor_id is not None:
        await require_membership(
            session, project_id=project_id, user_id=actor_id, write=True
        )

    project = await _get_project_for_update(session, project_id=project_id)
    if isinstance(getattr(project, "archived_at", None), datetime):
        raise ProjectArchived(project_id)

    changed = False
    for field, new_value in validated_updates.items():
        old_value = getattr(project, field)
        if old_value != new_value:
            setattr(project, field, new_value)
            changed = True

    if not changed:
        return project

    name = project.name
    try:
        await session.flush()
    except IntegrityError as exc:
        if violates_constraint(exc, "projects_name_key"):
            raise ProjectExists(name) from exc
        raise
    await session.refresh(project)

    return project


async def archive_project(
    session: AsyncSession, *, project_id: int, actor_id: int | None = None
) -> Project:
    """Archive an active project by setting an aware UTC timestamp."""
    if actor_id is not None:
        await require_membership(
            session, project_id=project_id, user_id=actor_id, write=True
        )

    project = await _get_project_for_update(session, project_id=project_id)
    if isinstance(getattr(project, "archived_at", None), datetime):
        raise ProjectArchived(project_id)

    project.archived_at = datetime.now(timezone.utc)
    await session.flush()
    await session.refresh(project)
    return project


async def restore_project(
    session: AsyncSession, *, project_id: int, actor_id: int | None = None
) -> Project:
    """Restore an archived project by clearing archived_at."""
    if actor_id is not None:
        await require_membership(session, project_id=project_id, user_id=actor_id)

    project = await _get_project_for_update(session, project_id=project_id)
    if not isinstance(getattr(project, "archived_at", None), datetime):
        raise ProjectNotArchived(project_id)

    project.archived_at = None
    await session.flush()
    await session.refresh(project)
    return project
