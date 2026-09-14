import enum
from datetime import date, datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import ENUM as PGEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.comments import Comment
    from app.db.project import Project
    from app.db.sprints import Sprint
    from app.db.task_activity_log import TaskActivityLog
    from app.db.users import User


class TaskStatus(str, enum.Enum):
    TODO = "TODO"
    IN_PROGRESS = "IN_PROGRESS"
    IN_REVIEW = "IN_REVIEW"
    BLOCKED = "BLOCKED"
    DONE = "DONE"
    CANCELLED = "CANCELLED"


class TaskPriority(str, enum.Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class Task(Base):
    __tablename__ = "task"

    id: Mapped[int] = mapped_column(primary_key=True)

    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sprint_id: Mapped[int | None] = mapped_column(
        ForeignKey("sprints.id", ondelete="SET NULL"), nullable=True, index=True
    )

    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[TaskStatus] = mapped_column(
        PGEnum(TaskStatus, name="task_status", create_type=True),
        nullable=False,
        default=TaskStatus.TODO,
        server_default=TaskStatus.TODO.value,
    )
    priority: Mapped[TaskPriority] = mapped_column(
        PGEnum(TaskPriority, name="task_priority", create_type=True),
        nullable=False,
        default=TaskPriority.MEDIUM,
        server_default=TaskPriority.MEDIUM.value,
    )

    assignee_id: Mapped[int | None] = mapped_column(
        ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_by: Mapped[int] = mapped_column(
        ForeignKey("user.id", ondelete="RESTRICT"), nullable=False
    )

    story_points: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), onupdate=func.now(), nullable=False
    )
    completed_at: Mapped[datetime | None] = mapped_column(nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(nullable=True)

    # # --- relationships ---
    sprint: Mapped[Optional["Sprint"]] = relationship(back_populates="tasks")  # noqa: UP037, UP045
    project: Mapped["Project"] = relationship("Project", back_populates="tasks")  # noqa: UP037
    assignee: Mapped[Optional["User"]] = relationship(  # noqa: UP037, UP045
        foreign_keys=[assignee_id], back_populates="assigned_tasks"
    )
    reporter: Mapped["User"] = relationship(  # noqa: UP037
        foreign_keys=[created_by], back_populates="reported_tasks"
    )
    activity_logs: Mapped[list["TaskActivityLog"]] = relationship(  # noqa: UP037
        "TaskActivityLog", back_populates="task"
    )

    comments: Mapped[list["Comment"]] = relationship("Comment", back_populates="task")  # noqa: UP037
    __table_args__ = (
        CheckConstraint("story_points >= 0", name="ck_task_story_points_positive"),
        Index("idx_task_project_status", "project_id", "status"),
    )
