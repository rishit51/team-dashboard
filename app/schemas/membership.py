from pydantic import BaseModel, ConfigDict, Field

from app.db.roles import UserRole


class MembershipCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    email: str = Field(min_length=1)
    role: UserRole


class MembershipUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: UserRole


class MembershipRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    user_id: int
    role: UserRole


class MembershipRead(MembershipRecord):
    email: str
    name: str


class MembershipList(BaseModel):
    items: list[MembershipRead]
    total: int
    limit: int
    offset: int
