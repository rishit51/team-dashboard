"""Added relationships and changed defaults

Revision ID: 941914398c61
Revises: 7d036351483c
Create Date: 2026-09-11 11:34:56.992308

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '941914398c61'
down_revision: Union[str, Sequence[str], None] = '7d036351483c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
