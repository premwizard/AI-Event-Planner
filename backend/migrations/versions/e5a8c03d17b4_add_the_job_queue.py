"""add the job queue

Revision ID: e5a8c03d17b4
Revises: c41d7e90b2f8
Create Date: 2026-12-24 12:00:00.000000
"""

from collections.abc import Sequence
from pathlib import Path

from alembic import op

revision: str = "e5a8c03d17b4"
down_revision: str | Sequence[str] | None = "c41d7e90b2f8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Procrastinate's own schema, copied so that updating the package cannot change this migration.
# A later version that changes the tables needs a new migration with the package's SQL.
SCHEMA = Path(__file__).parents[1] / "sql" / "procrastinate_3_12.sql"

REMOVE = """
DROP TABLE procrastinate_events, procrastinate_periodic_defers,
    procrastinate_jobs, procrastinate_workers CASCADE;
DO $$
DECLARE item record;
BEGIN
    FOR item IN SELECT oid::regprocedure AS name FROM pg_proc
        WHERE proname LIKE 'procrastinate\\_%' AND pronamespace = current_schema()::regnamespace
    LOOP EXECUTE 'DROP FUNCTION ' || item.name; END LOOP;
    FOR item IN SELECT oid::regtype AS name FROM pg_type
        WHERE typname LIKE 'procrastinate\\_%' AND typnamespace = current_schema()::regnamespace
    LOOP EXECUTE 'DROP TYPE ' || item.name; END LOOP;
END $$;
"""


def _run(sql: str) -> None:
    # Straight to the driver: the SQL holds percent signs and many statements.
    op.get_bind().connection.driver_connection.execute(sql)


def upgrade() -> None:
    _run(SCHEMA.read_text(encoding="utf-8"))


def downgrade() -> None:
    _run(REMOVE)
