import enum

from sqlalchemy import Enum, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class UserRole(str, enum.Enum):
    MANAGER = "manager"
    TEAM_MEMBER = "team_member"


class ProjectMembership(Base):
    __tablename__ = "project_membership"
    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("user.id", ondelete="CASCADE"))
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE")
    )
    role: Mapped[UserRole] = mapped_column(Enum(UserRole))

    __table_args__ = (
        UniqueConstraint("user_id", "project_id", name="uq_user_project_membership"),
    )
