"""Add one-level comment reply references.

Revision ID: 91ac40b5e201
Revises: de8dd3fe75a2
"""
from alembic import op
import sqlalchemy as sa

revision = "91ac40b5e201"
down_revision = "de8dd3fe75a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("comments", sa.Column("parent_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_comments_parent_id", "comments", "comments", ["parent_id"], ["id"], ondelete="CASCADE",
    )
    op.create_index(
        "idx_comment_task_parent_created", "comments", ["task_id", "parent_id", "created_at", "id"],
    )


def downgrade() -> None:
    op.drop_index("idx_comment_task_parent_created", table_name="comments")
    op.drop_constraint("fk_comments_parent_id", "comments", type_="foreignkey")
    op.drop_column("comments", "parent_id")
