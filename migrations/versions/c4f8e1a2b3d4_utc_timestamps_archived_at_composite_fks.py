"""UTC timestamps, Project.archived_at, composite FKs, and DONE completion check.

Revision ID: c4f8e1a2b3d4
Revises: 91ac40b5e201
Create Date: 2026-12-20 15:50:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4f8e1a2b3d4"
down_revision: str | Sequence[str] | None = "91ac40b5e201"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TIMESTAMP_COLUMNS: tuple[tuple[str, str, bool, bool], ...] = (
    ("projects", "created_at", False, True),
    ("projects", "updated_at", False, True),
    ("user", "created_at", False, True),
    ("user", "updated_at", False, True),
    ("user", "deactivated_at", True, False),
    ("sprints", "created_at", False, True),
    ("sprints", "updated_at", False, True),
    ("task", "created_at", False, True),
    ("task", "updated_at", False, True),
    ("task", "completed_at", True, False),
    ("task", "deleted_at", True, False),
    ("comments", "created_at", False, True),
    ("comments", "updated_at", False, True),
    ("comments", "deleted_at", True, False),
    ("task_activity_logs", "created_at", False, True),
)


def _alter_timestamps(*, to_timezone: bool) -> None:
    columns = _TIMESTAMP_COLUMNS if to_timezone else reversed(_TIMESTAMP_COLUMNS)
    for table, column, nullable, has_server_default in columns:
        op.alter_column(
            table,
            column,
            existing_type=sa.DateTime(timezone=not to_timezone),
            type_=sa.DateTime(timezone=to_timezone),
            existing_nullable=nullable,
            existing_server_default=sa.text("now()") if has_server_default else None,
            postgresql_using=f"{column} AT TIME ZONE 'UTC'",
        )


def _drop_single_task_sprint_fk() -> None:
    if not op.get_context().as_sql:
        bind = op.get_bind()
        inspector = sa.inspect(bind)
        for fk in inspector.get_foreign_keys("task"):
            if fk["referred_table"] == "sprints" and fk["constrained_columns"] == [
                "sprint_id"
            ]:
                if fk["name"]:
                    op.drop_constraint(fk["name"], "task", type_="foreignkey")
                    return
    op.drop_constraint("task_sprint_id_fkey", "task", type_="foreignkey")


def upgrade() -> None:
    """Upgrade schema."""
    _alter_timestamps(to_timezone=True)
    op.add_column(
        "projects",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_unique_constraint(
        "uq_sprints_id_project_id", "sprints", ["id", "project_id"]
    )
    _drop_single_task_sprint_fk()
    op.create_foreign_key(
        "fk_task_sprint_project",
        "task",
        "sprints",
        ["sprint_id", "project_id"],
        ["id", "project_id"],
        ondelete="SET NULL (sprint_id)",
    )

    op.execute(
        "UPDATE task SET completed_at = COALESCE(updated_at, created_at, now()) "
        "WHERE status = 'DONE' AND completed_at IS NULL"
    )
    op.execute(
        "UPDATE task SET completed_at = NULL "
        "WHERE status <> 'DONE' AND completed_at IS NOT NULL"
    )
    op.create_check_constraint(
        "ck_task_done_completed_at",
        "task",
        "(status = 'DONE') = (completed_at IS NOT NULL)",
    )

    op.create_unique_constraint(
        "uq_comments_id_task_id", "comments", ["id", "task_id"]
    )
    op.drop_constraint("fk_comments_parent_id", "comments", type_="foreignkey")
    op.create_foreign_key(
        "fk_comments_parent_id",
        "comments",
        "comments",
        ["parent_id", "task_id"],
        ["id", "task_id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("fk_comments_parent_id", "comments", type_="foreignkey")
    op.create_foreign_key(
        "fk_comments_parent_id",
        "comments",
        "comments",
        ["parent_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.drop_constraint("uq_comments_id_task_id", "comments", type_="unique")

    op.drop_constraint("ck_task_done_completed_at", "task", type_="check")
    op.drop_constraint("fk_task_sprint_project", "task", type_="foreignkey")
    op.create_foreign_key(
        "task_sprint_id_fkey",
        "task",
        "sprints",
        ["sprint_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.drop_constraint("uq_sprints_id_project_id", "sprints", type_="unique")

    op.drop_column("projects", "archived_at")
    _alter_timestamps(to_timezone=False)
