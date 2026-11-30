from datetime import date
from enum import StrEnum

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions.sprints import (
    SprintDatesIncomplete,
    SprintDurationError,
    SprintNameEmpty,
    SprintNameTaken,
    SprintNotFound,
)
from app.core.generic_enums import SortOrder
from app.core.sentinels import UNSET, Unset
from app.db.errors import violates_constraint
from app.db.sprints import Sprint
from app.schemas.sprints import SprintList, SprintRead


class SprintStatus(StrEnum):
    UPCOMING = "upcoming"
    ACTIVE = "active"
    COMPLETED = "completed"
    UNSCHEDULED = "unscheduled"


class SprintOrderBy(StrEnum):
    START_DATE = "start_date"
    END_DATE = "end_date"
    NAME = "name"
    CREATED_AT = "created_at"


async def create_sprint(
    session: AsyncSession,
    *,
    project_id: int,
    name: str,
    start_date: date | None = None,
    end_date: date | None = None,
) -> Sprint:
    if not name.strip():
        raise SprintNameEmpty()

    if (start_date is None) != (end_date is None):
        raise SprintDatesIncomplete()

    if start_date and end_date and start_date >= end_date:
        raise SprintDurationError(start_date, end_date)

    sprint = Sprint(
        project_id=project_id,
        name=name.strip(),
        start_date=start_date,
        end_date=end_date,
    )

    session.add(sprint)
    try:
        await session.flush()
    except IntegrityError as exc:
        if violates_constraint(exc, "unique_sprint_name_per_project"):
            raise SprintNameTaken(name.strip(), project_id) from exc
        raise

    await session.refresh(sprint)

    return sprint


ORDER_BY_COLUMNS = {
    SprintOrderBy.CREATED_AT: Sprint.created_at,
    SprintOrderBy.START_DATE: Sprint.start_date,
    SprintOrderBy.END_DATE: Sprint.end_date,
    SprintOrderBy.NAME: Sprint.name,
}


async def get_sprints(
    session: AsyncSession,
    *,
    project_id: int,
    limit: int = 50,
    offset: int = 0,
    status: SprintStatus | None = None,
    order_by: SprintOrderBy = SprintOrderBy.CREATED_AT,
    order: SortOrder = SortOrder.DESCENDING,
) -> SprintList:

    stmt = select(Sprint).where(Sprint.project_id == project_id)

    # -------------------------
    # Status filter
    # -------------------------

    if status == SprintStatus.ACTIVE:
        stmt = stmt.where(
            Sprint.start_date <= func.current_date(),
            Sprint.end_date >= func.current_date(),
        )

    elif status == SprintStatus.COMPLETED:
        stmt = stmt.where(
            Sprint.end_date < func.current_date(),
        )

    elif status == SprintStatus.UPCOMING:
        stmt = stmt.where(
            Sprint.start_date > func.current_date(),
        )

    elif status == SprintStatus.UNSCHEDULED:
        stmt = stmt.where(Sprint.start_date.is_(None), Sprint.end_date.is_(None))

    # -------------------------
    # Count
    # -------------------------

    count_stmt = select(func.count()).select_from(stmt.subquery())

    total_result = await session.execute(count_stmt)
    total = total_result.scalar_one()

    # -------------------------
    # Ordering
    # -------------------------

    column = ORDER_BY_COLUMNS[order_by]

    if order == SortOrder.DESCENDING:
        column = column.desc()
    else:
        column = column.asc()

    stmt = stmt.order_by(
        column,
        Sprint.id.desc(),
    )

    # -------------------------
    # Pagination
    # -------------------------

    stmt = stmt.offset(offset).limit(limit)

    result = await session.execute(stmt)

    sprints = result.scalars().all()

    return SprintList(
        items=[SprintRead.model_validate(sprint) for sprint in sprints],
        total=total,
        limit=limit,
        offset=offset,
    )


async def get_sprint(
    session: AsyncSession,
    *,
    project_id: int,
    sprint_id: int,
) -> Sprint:

    stmt = select(Sprint).where(
        Sprint.id == sprint_id,
        Sprint.project_id == project_id,
    )

    result = await session.execute(stmt)

    sprint = result.scalar_one_or_none()
    if sprint is None:
        raise SprintNotFound(sprint_id)
    return sprint


async def update_sprint(
    session: AsyncSession,
    *,
    project_id: int,
    sprint_id: int,
    name: str | None = None,
    start_date: date | None | Unset = UNSET,
    end_date: date | None | Unset = UNSET,
) -> Sprint:

    sprint = await get_sprint(
        session,
        project_id=project_id,
        sprint_id=sprint_id,
    )

    new_name = sprint.name if name is None else name.strip()
    new_start_date = sprint.start_date if start_date is UNSET else start_date
    new_end_date = sprint.end_date if end_date is UNSET else end_date

    if not new_name:
        raise SprintNameEmpty()

    if (new_start_date is None) != (new_end_date is None):
        raise SprintDatesIncomplete()

    if new_end_date and new_start_date and new_start_date >= new_end_date:
        raise SprintDurationError(new_start_date, new_end_date)

    sprint.name = new_name
    sprint.start_date = new_start_date
    sprint.end_date = new_end_date
    try:
        await session.flush()
    except IntegrityError as exc:
        if violates_constraint(exc, "unique_sprint_name_per_project"):
            raise SprintNameTaken(new_name, project_id) from exc
        raise
    await session.refresh(sprint)

    return sprint


async def delete_sprint(
    session: AsyncSession,
    *,
    project_id: int,
    sprint_id: int,
) -> None:

    sprint = await get_sprint(
        session,
        project_id=project_id,
        sprint_id=sprint_id,
    )

    await session.delete(sprint)
    await session.flush()
