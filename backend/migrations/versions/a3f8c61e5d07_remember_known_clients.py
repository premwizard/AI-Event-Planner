"""remember the clients that have signed in to an account

Revision ID: a3f8c61e5d07
Revises: d4a96c02e7b1
Create Date: 2026-12-24 23:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a3f8c61e5d07"
down_revision: str | Sequence[str] | None = "d4a96c02e7b1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NOW = sa.text("now()")


def upgrade() -> None:
    op.create_table(
        "known_clients",
        sa.Column("account", sa.String(64), nullable=False),
        sa.Column("client", sa.String(64), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_known_clients"),
        sa.UniqueConstraint("account", "client", name="uq_known_clients_account_client"),
    )
    op.create_index("ix_known_clients_ends_at", "known_clients", ["ends_at"])


def downgrade() -> None:
    op.drop_table("known_clients")
