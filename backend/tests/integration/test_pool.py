from typing import Annotated

import pytest
from fastapi import Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session
from app.main import create_app
from tests.conftest import client_for


@pytest.fixture
async def busy_client(settings):
    """A client whose only database connection is already taken."""
    tiny = {"db_pool_size": 1, "db_max_overflow": 0, "db_pool_timeout_seconds": 0.1}
    app = create_app(settings.model_copy(update=tiny))

    @app.get("/test/query")
    async def query(session: Annotated[AsyncSession, Depends(get_session)]):
        await session.execute(text("SELECT 1"))

    async with app.state.engine.connect(), client_for(app) as client:
        yield client
    await app.state.engine.dispose()


@pytest.mark.parametrize("path", ["/test/query", "/ready"])
async def test_exhausted_pool_is_503_server_busy(busy_client, path):
    r = await busy_client.get(path)
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "server_busy"
