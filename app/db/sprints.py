from datetime import date, datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.project import Project
    from app.db.tasks import Task


class Sprint(Base):
    __tablename__ = "sprints"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now()
    )
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    tasks: Mapped[list["Task"]] = relationship("Task", back_populates="sprint")  # noqa: UP037

    project: Mapped["Project"] = relationship("Project", back_populates="sprints")  # noqa: UP037

    __table_args__ = (
        UniqueConstraint("name", "project_id", name="unique_sprint_name_per_project"),
        CheckConstraint("start_date < end_date", name="valid_date_sprints"),
        CheckConstraint(
            "(start_date IS NULL) = (end_date IS NULL)",
            name="sprint_dates_both_or_neither",
        ),
        Index("idx_sprint_projectId", "project_id"),
    )
