"""count sign-in tries by account and client

Revision ID: b7e2d95a4c16
Revises: 6f2f684929cf
Create Date: 2026-12-24 22:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b7e2d95a4c16"
down_revision: str | Sequence[str] | None = "6f2f684929cf"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NOW = sa.text("now()")


def upgrade() -> None:
    op.create_table(
        "sign_in_tries",
        sa.Column("account", sa.String(64), nullable=False),
        sa.Column("client", sa.String(64), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_sign_in_tries"),
        sa.UniqueConstraint("account", "client", name="uq_sign_in_tries_account_client"),
    )
    op.create_index("ix_sign_in_tries_ends_at", "sign_in_tries", ["ends_at"])
    # Replaced by the table above. They only held the tries of the last minute.
    op.drop_column("users", "failed_tries")
    op.drop_column("users", "last_try_at")


def downgrade() -> None:
    op.add_column(
        "users", sa.Column("failed_tries", sa.Integer(), server_default="0", nullable=False)
    )
    op.add_column("users", sa.Column("last_try_at", sa.DateTime(timezone=True), nullable=True))
    op.drop_table("sign_in_tries")
