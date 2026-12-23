import uuid
from datetime import UTC

import pytest
from sqlalchemy import MetaData, text
from sqlalchemy.exc import DBAPIError

from app.core.database import create_engine, create_session_factory
from app.main import create_app
from app.models.base import Base


class ThrowawayBase(Base):
    """Keeps test tables out of the metadata that migrations are generated from."""

    __abstract__ = True
    metadata = MetaData()


class Sample(ThrowawayBase):
    __tablename__ = "sample"


async def test_sessions_limit_statement_time(settings):
    limited = settings.model_copy(update={"statement_timeout_ms": 1234})
    engine = create_engine(limited)
    factory = create_session_factory(engine, limited)
    async with factory() as session:
        first = await session.scalar(text("SHOW statement_timeout"))
        await session.commit()
        # The limit is per transaction, so it must be applied again after a commit.
        second = await session.scalar(text("SHOW statement_timeout"))
    await engine.dispose()
    assert (first, second) == ("1234ms", "1234ms")


async def test_limits_do_not_stay_on_the_connection(settings):
    # Behind a pooler the next user of the connection may be another program.
    names = ("statement_timeout", "timezone")
    show = text("SELECT " + ", ".join(f"current_setting('{name}')" for name in names))
    engine = create_engine(settings.model_copy(update={"db_pool_size": 1, "db_max_overflow": 0}))
    # Not our default on purpose, so a setting left behind cannot match it by chance.
    async with engine.connect() as connection:
        await connection.exec_driver_sql(
            "SET statement_timeout = 4321; SET timezone = 'Asia/Tokyo'"
        )
        await connection.commit()
    async with create_session_factory(engine, settings)() as session:
        during = (await session.execute(show)).one()
        await session.commit()
    async with engine.connect() as connection:
        after = (await connection.execute(show)).one()
    await engine.dispose()
    assert (tuple(during), tuple(after)) == (("5s", "UTC"), ("4321ms", "Asia/Tokyo"))


async def test_no_statement_is_ever_prepared(settings):
    engine = create_engine(settings)
    async with engine.connect() as connection:
        # By default the driver prepares a statement once it has run five times.
        for _ in range(10):
            await connection.execute(text("SELECT CAST(:n AS int)"), {"n": 1})
        prepared = await connection.scalar(text("SELECT count(*) FROM pg_prepared_statements"))
    await engine.dispose()
    assert prepared == 0


async def test_error_messages_leave_out_the_values(settings):
    engine = create_engine(settings)
    async with engine.connect() as connection:
        with pytest.raises(DBAPIError) as caught:
            # Fails in a way that makes Postgres itself say nothing about the value.
            await connection.execute(text("SELECT :value FROM no_such_table"), {"value": "s3cret"})
    await engine.dispose()
    assert "no_such_table" in str(caught.value)
    assert "s3cret" not in str(caught.value)


def test_the_sample_table_is_not_part_of_the_application():
    assert "sample" not in Base.metadata.tables


async def test_base_gives_an_id_and_a_utc_timestamp(session):
    connection = await session.connection()
    await connection.run_sync(Sample.__table__.create)
    row = Sample()
    session.add(row)
    await session.commit()
    await session.refresh(row)
    assert isinstance(row.id, uuid.UUID)
    assert row.created_at.utcoffset() == UTC.utcoffset(None)


async def test_committed_work_is_still_rolled_back_after_the_test(session, settings):
    await session.execute(text("CREATE TABLE leak_check (id int)"))
    await session.commit()
    engine = create_engine(settings)
    async with engine.connect() as outside:
        assert await outside.scalar(text("SELECT to_regclass('leak_check')")) is None
    await engine.dispose()


async def test_engine_is_disposed_at_shutdown(settings):
    app = create_app(settings)
    pool = app.state.engine.pool
    async with app.router.lifespan_context(app):
        pass
    # Disposing an engine replaces its pool with a fresh one.
    assert app.state.engine.pool is not pool


async def test_signing_keys_are_closed_at_shutdown(settings):
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        app.state.signing_keys.threads.submit(int).result()
    with pytest.raises(RuntimeError, match="shutdown"):
        app.state.signing_keys.threads.submit(int)
