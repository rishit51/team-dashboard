import enum
from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import DateTime, ForeignKey, Index, func
from sqlalchemy.dialects.postgresql import ENUM as PGEnum
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.tasks import Task
    from app.db.users import User


class ActivityAction(str, enum.Enum):
    CREATED = "CREATED"
    MODIFIED = "MODIFIED"
    ASSIGNED = "ASSIGNED"
    DELETED = "DELETED"


class TaskActivityLog(Base):
    __tablename__ = "task_activity_logs"

    id: Mapped[int] = mapped_column(primary_key=True)

    task_id: Mapped[int] = mapped_column(
        ForeignKey("task.id", ondelete="CASCADE"), nullable=False, index=True
    )
    actor_id: Mapped[int | None] = mapped_column(
        ForeignKey("user.id", ondelete="SET NULL"), nullable=True
    )
    action: Mapped[ActivityAction] = mapped_column(
        PGEnum(ActivityAction, name="activity_action", create_type=True),
        nullable=False,
    )
    changes: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    # --- relationships ---
    task: Mapped["Task"] = relationship("Task", back_populates="activity_logs")  # noqa: UP037
    actor: Mapped[Optional["User"]] = relationship("User")  # noqa: UP037, UP045

    __table_args__ = (Index("idx_activity_task_created", "task_id", "created_at"),)
