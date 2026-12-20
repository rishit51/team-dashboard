from datetime import date
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field
from pydantic import ValidationError as SchemaValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.base_exceptions import ValidationError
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
from app.db.task_activity_log import ActivityAction, TaskActivityLog
from app.db.tasks import Task
from app.schemas.sprints import SprintCreate, SprintList, SprintRead, SprintUpdate


class InvalidSprintData(ValidationError):
    """Sprint input violates the supported fields or constraints."""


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


class SprintListQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: SprintStatus | None = None
    order_by: SprintOrderBy = SprintOrderBy.CREATED_AT
    order: SortOrder = SortOrder.DESCENDING
    limit: int = Field(default=50, ge=1, le=100, strict=True)
    offset: int = Field(default=0, ge=0, strict=True)


def _validate_sprint_input(schema: type[BaseModel], values: BaseModel | dict) -> dict:
    if isinstance(values, schema):
        return values.model_dump(exclude_unset=True)
    if isinstance(values, BaseModel):
        raise InvalidSprintData(f"Expected {schema.__name__}, got {type(values).__name__}")
    try:
        return schema.model_validate(values).model_dump(exclude_unset=True)
    except SchemaValidationError as exc:
        detail = "; ".join(
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()
        )
        raise InvalidSprintData(detail) from exc


async def create_sprint(
    session: AsyncSession,
    *,
    project_id: int,
    name: str,
    start_date: date | None = None,
    end_date: date | None = None,
) -> Sprint:
    if isinstance(name, str) and not name.strip():
        raise SprintNameEmpty()

    fields = _validate_sprint_input(
        SprintCreate,
        {
            "name": name,
            "start_date": start_date,
            "end_date": end_date,
        },
    )

    validated_start = fields.get("start_date")
    validated_end = fields.get("end_date")

    if (validated_start is None) != (validated_end is None):
        raise SprintDatesIncomplete()

    if validated_start and validated_end and validated_start >= validated_end:
        raise SprintDurationError(validated_start, validated_end)

    sprint = Sprint(
        project_id=project_id,
        **fields,
    )

    session.add(sprint)
    try:
        await session.flush()
    except IntegrityError as exc:
        if violates_constraint(exc, "unique_sprint_name_per_project"):
            raise SprintNameTaken(fields["name"], project_id) from exc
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
    query = _validate_sprint_input(
        SprintListQuery,
        {
            "status": status,
            "order_by": order_by,
            "order": order,
            "limit": limit,
            "offset": offset,
        },
    )
    status = query["status"]
    order_by = query["order_by"]
    order = query["order"]
    limit = query["limit"]
    offset = query["offset"]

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
    # Ordering (deterministic with id tie-breaker; nullable dates always last)
    # -------------------------

    column = ORDER_BY_COLUMNS[order_by]
    is_nullable_date = order_by in (SprintOrderBy.START_DATE, SprintOrderBy.END_DATE)

    if order == SortOrder.DESCENDING:
        ordered_col = column.desc().nulls_last() if is_nullable_date else column.desc()
        id_tiebreak = Sprint.id.desc()
    else:
        ordered_col = column.asc().nulls_last() if is_nullable_date else column.asc()
        id_tiebreak = Sprint.id.asc()

    stmt = stmt.order_by(ordered_col, id_tiebreak)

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
    for_update: bool = False,
) -> Sprint:
    stmt = select(Sprint).where(
        Sprint.id == sprint_id,
        Sprint.project_id == project_id,
    )
    if for_update:
        stmt = stmt.with_for_update()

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
    name: str | Unset = UNSET,
    start_date: date | None | Unset = UNSET,
    end_date: date | None | Unset = UNSET,
) -> Sprint:
    raw_updates: dict = {}
    if name is not UNSET:
        if isinstance(name, str) and not name.strip():
            raise SprintNameEmpty()
        raw_updates["name"] = name
    if start_date is not UNSET:
        raw_updates["start_date"] = start_date
    if end_date is not UNSET:
        raw_updates["end_date"] = end_date

    updates = _validate_sprint_input(SprintUpdate, raw_updates)

    sprint = await get_sprint(
        session,
        project_id=project_id,
        sprint_id=sprint_id,
        for_update=True,
    )

    new_name = updates.get("name", sprint.name)
    new_start_date = (
        updates["start_date"] if "start_date" in updates else sprint.start_date
    )
    new_end_date = updates["end_date"] if "end_date" in updates else sprint.end_date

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
    actor_id: int,
) -> None:
    sprint = await get_sprint(
        session,
        project_id=project_id,
        sprint_id=sprint_id,
        for_update=True,
    )

    # Move ALL tasks (including soft-deleted ones) to backlog with per-task audit log.
    tasks_stmt = (
        select(Task)
        .where(
            Task.project_id == project_id,
            Task.sprint_id == sprint_id,
        )
        .order_by(Task.id.asc())
        .with_for_update()
    )
    tasks = list((await session.execute(tasks_stmt)).scalars().all())
    for task in tasks:
        task.sprint_id = None
        session.add(
            TaskActivityLog(
                task_id=task.id,
                actor_id=actor_id,
                action=ActivityAction.MODIFIED,
                changes={"sprint_id": {"old": sprint_id, "new": None}},
            )
        )

    if tasks:
        await session.flush()

    await session.delete(sprint)
    await session.flush()
