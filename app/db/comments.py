from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import (
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.tasks import Task
    from app.db.users import User


class Comment(Base):
    __tablename__ = "comments"

    id: Mapped[int] = mapped_column(primary_key=True)

    task_id: Mapped[int] = mapped_column(
        ForeignKey("task.id", ondelete="CASCADE"), nullable=False, index=True
    )
    author_id: Mapped[int] = mapped_column(
        ForeignKey("user.id", ondelete="CASCADE"), nullable=False
    )

    body: Mapped[str] = mapped_column(Text, nullable=False)
    parent_id: Mapped[int | None] = mapped_column(nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # --- relationships ---
    task: Mapped["Task"] = relationship("Task", back_populates="comments")  # noqa: UP037
    author: Mapped["User"] = relationship("User")  # noqa: UP037
    parent: Mapped[Optional["Comment"]] = relationship(  # noqa: UP037, UP045
        "Comment",
        back_populates="replies",
        primaryjoin="and_(foreign(Comment.parent_id) == remote(Comment.id), Comment.task_id == remote(Comment.task_id))",
    )
    replies: Mapped[list["Comment"]] = relationship(  # noqa: UP037
        "Comment",
        back_populates="parent",
        primaryjoin="and_(Comment.id == remote(foreign(Comment.parent_id)), Comment.task_id == remote(Comment.task_id))",
        cascade="save-update, merge, delete",
        passive_deletes=True,
    )

    __table_args__ = (
        UniqueConstraint("id", "task_id", name="uq_comments_id_task_id"),
        ForeignKeyConstraint(
            ["parent_id", "task_id"],
            ["comments.id", "comments.task_id"],
            ondelete="CASCADE",
            name="fk_comments_parent_id",
        ),
        Index("idx_comment_task_created", "task_id", "created_at"),
        Index("idx_comment_task_parent_created", "task_id", "parent_id", "created_at", "id"),
    )
