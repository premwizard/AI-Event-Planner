"""number vendor quote changes and remember their requests

Revision ID: d4a96c02e7b1
Revises: b7e2d95a4c16
Create Date: 2026-12-24 23:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d4a96c02e7b1"
down_revision: str | Sequence[str] | None = "b7e2d95a4c16"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "vendor_quotes", sa.Column("version", sa.Integer(), server_default="1", nullable=False)
    )
    op.add_column("vendor_quotes", sa.Column("request_id", sa.Uuid(), nullable=True))
    op.create_unique_constraint(
        op.f("uq_vendor_quotes_workspace_id_request_id"),
        "vendor_quotes",
        ["workspace_id", "request_id"],
    )


def downgrade() -> None:
    op.drop_constraint(op.f("uq_vendor_quotes_workspace_id_request_id"), "vendor_quotes")
    op.drop_column("vendor_quotes", "request_id")
    op.drop_column("vendor_quotes", "version")
