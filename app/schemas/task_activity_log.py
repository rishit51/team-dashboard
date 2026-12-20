from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.core.generic_enums import SortOrder
from app.db.task_activity_log import ActivityAction


class TaskActivityLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    actor_name: str | None
    action: ActivityAction
    changes: dict[str, Any] | None
    created_at: datetime


class TaskActivityLogList(BaseModel):
    items: list[TaskActivityLogRead]
    total: int
    limit: int
    offset: int


class TaskActivityListQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")

    order: SortOrder = SortOrder.DESCENDING
    limit: int = Field(default=50, ge=1, le=100, strict=True)
    offset: int = Field(default=0, ge=0, strict=True)
