from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CommentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: str = Field(min_length=1)

    @field_validator("body", mode="before")
    @classmethod
    def strip_body(cls, value):
        return value.strip() if isinstance(value, str) else value


class CommentCreate(CommentUpdate):
    parent_id: int | None = Field(default=None, gt=0)


class CommentRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    author_id: int
    parent_id: int | None
    body: str
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None


class CommentRead(CommentRecord):
    author_name: str
    reply_count: int


class CommentList(BaseModel):
    items: list[CommentRead]
    total: int
    limit: int
    offset: int
