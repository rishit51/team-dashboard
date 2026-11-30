from pydantic import BaseModel, ConfigDict

from app.db.roles import UserRole


class MembershipCreate(BaseModel):
    email: str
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
