"""index the answers and suggestions that are not finished

Revision ID: d7f3b1a96e24
Revises: c0b46809562e
Create Date: 2026-12-25 01:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d7f3b1a96e24"
down_revision: str | Sequence[str] | None = "c0b46809562e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "ix_assistant_runs_open",
        "assistant_runs",
        ["created_at"],
        postgresql_where=sa.text("status IN ('running', 'waiting')"),
    )
    op.create_index(
        "ix_assistant_proposals_pending",
        "assistant_proposals",
        ["expires_at"],
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_index("ix_assistant_proposals_pending", "assistant_proposals")
    op.drop_index("ix_assistant_runs_open", "assistant_runs")
