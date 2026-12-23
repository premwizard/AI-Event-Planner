"""index the past event list

Revision ID: 9d2f41b7a6c3
Revises: ab6ccb63df4c
Create Date: 2026-12-24 05:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "9d2f41b7a6c3"
down_revision: str | Sequence[str] | None = "ab6ccb63df4c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NAME = "ix_events_workspace_id_stage_event_date_id"


def upgrade() -> None:
    op.create_index(NAME, "events", ["workspace_id", "stage", "event_date", "id"])


def downgrade() -> None:
    op.drop_index(NAME, table_name="events")
