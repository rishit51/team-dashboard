from datetime import date, datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.generic_enums import SortOrder
from app.db.tasks import TaskPriority, TaskStatus


class TaskOrderBy(StrEnum):
    CREATED_AT = "created_at"
    UPDATED_AT = "updated_at"
    DUE_DATE = "due_date"
    PRIORITY = "priority"
    STATUS = "status"
    TITLE = "title"
    DELETED_AT = "deleted_at"


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    status: TaskStatus = TaskStatus.TODO
    priority: TaskPriority = TaskPriority.MEDIUM
    assignee_id: int | None = Field(default=None, gt=0, strict=True)
    story_points: int | None = Field(default=None, ge=0, le=32767, strict=True)
    sprint_id: int | None = Field(default=None, gt=0, strict=True)
    due_date: date | None = None

    @field_validator("title", mode="before")
    @classmethod
    def strip_title(cls, value):
        return value.strip() if isinstance(value, str) else value


class TaskRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    sprint_id: int | None
    title: str
    description: str | None
    status: TaskStatus
    priority: TaskPriority
    assignee_id: int | None
    created_by: int
    story_points: int | None
    due_date: date | None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None
    deleted_at: datetime | None = None


class TaskList(BaseModel):
    items: list[TaskRead]
    total: int
    limit: int
    offset: int


class TaskListQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_status: TaskStatus | None = None
    priority: TaskPriority | None = None
    sprint_id: int | None = Field(default=None, gt=0, strict=True)
    assignee_id: int | None = Field(default=None, gt=0, strict=True)
    unassigned: bool = Field(default=False, strict=True)
    backlog: bool = Field(default=False, strict=True)
    overdue: bool = Field(default=False, strict=True)
    search: str | None = Field(default=None, max_length=255)
    include_deleted: bool = Field(default=False, strict=True)
    only_deleted: bool = Field(default=False, strict=True)
    order_by: TaskOrderBy = TaskOrderBy.CREATED_AT
    order: SortOrder = SortOrder.DESCENDING
    limit: int = Field(default=50, ge=1, le=100, strict=True)
    offset: int = Field(default=0, ge=0, strict=True)

    @field_validator("search", mode="before")
    @classmethod
    def normalize_search(cls, value):
        if isinstance(value, str):
            stripped = value.strip()
            return stripped or None
        return value

    @model_validator(mode="after")
    def validate_exclusive_filters(self):
        if self.backlog and self.sprint_id is not None:
            raise ValueError("cannot filter by both sprint_id and backlog")
        if self.unassigned and self.assignee_id is not None:
            raise ValueError("cannot filter by both assignee_id and unassigned")
        return self


class TaskUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    story_points: int | None = Field(default=None, ge=0, le=32767, strict=True)
    due_date: date | None = None

    @field_validator("title", mode="before")
    @classmethod
    def strip_title(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("title", "status", "priority")
    @classmethod
    def reject_null(cls, value):
        if value is None:
            raise ValueError("cannot be null")
        return value


class TaskAssign(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assignee_id: int | None = Field(gt=0, strict=True)


class TaskSprintAssign(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sprint_id: int | None = Field(gt=0, strict=True)
