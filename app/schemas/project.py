from datetime import datetime

from pydantic import BaseModel


class ProjectCreate(BaseModel):
    name: str
    description: str


class ProjectRead(BaseModel):
    name: str
    description: str
    id: int
    created_at: datetime
    updated_at: datetime
