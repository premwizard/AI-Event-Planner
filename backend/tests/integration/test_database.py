import uuid
from datetime import UTC

from sqlalchemy import MetaData, text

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
