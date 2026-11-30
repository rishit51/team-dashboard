from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db.tasks import TaskPriority, TaskStatus


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    priority: TaskPriority = TaskPriority.MEDIUM
    story_points: int | None = Field(default=None, ge=0, le=32767, strict=True)
    sprint_id: int | None = None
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

    assignee_id: int | None = Field(gt=0)


class TaskSprintAssign(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sprint_id: int | None = Field(gt=0)
