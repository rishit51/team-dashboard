from pydantic import BaseModel

from app.db.roles import UserRole


class MembershipCreate(BaseModel):
    user_id: int
    role: UserRole


class MembershipRead(BaseModel):
    id: int
    project_id: int
    user_id: int
    email: str
    role: UserRole

    class Config:
        from_attributes = True
