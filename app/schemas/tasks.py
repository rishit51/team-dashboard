from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.db.tasks import TaskPriority, TaskStatus


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    priority: TaskPriority = TaskPriority.MEDIUM
    story_points: int | None = Field(default=None, ge=0)
    sprint_id: int | None = None
    due_date: date | None = None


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
    title: str | None = None
    description: str | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    story_points: int | None = None
    due_date: date | None = None


class TaskAssign(BaseModel):
    assignee_id: int


class TaskSprintAssign(BaseModel):
    sprint_id: int | None
