"""name the pages that were not read

Revision ID: a93e5c1f70d8
Revises: a3f8c61e5d07
Create Date: 2026-12-24 22:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "a93e5c1f70d8"
down_revision: str | Sequence[str] | None = "a3f8c61e5d07"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    column = sa.Column(
        "unread_pages", postgresql.ARRAY(sa.Integer()), server_default="{}", nullable=False
    )
    op.add_column("documents", column)


def downgrade() -> None:
    op.drop_column("documents", "unread_pages")
