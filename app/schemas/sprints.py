from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


class SprintCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    start_date: date | None = None
    end_date: date | None = None


class SprintUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    start_date: date | None = None
    end_date: date | None = None


class SprintRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    name: str
    start_date: date | None
    end_date: date | None
    created_at: datetime


class SprintList(BaseModel):
    items: list[SprintRead]
    total: int
    limit: int
    offset: int
