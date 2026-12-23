from alembic import context
from sqlalchemy import create_engine, pool

from app.core.database import CONNECT_ARGS
from app.core.settings import get_settings
from app.models import Base


def run_migrations() -> None:
    # Tests pass their own database; the command line uses the application's.
    url = context.config.attributes.get("database_url") or get_settings().database_url
    engine = create_engine(url, poolclass=pool.NullPool, connect_args=CONNECT_ARGS)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


run_migrations()
