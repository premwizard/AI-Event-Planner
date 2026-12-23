"""A client that never reads its reply must not keep a database connection.

This needs a real server and real sockets: the in-process client always reads everything.
"""

import asyncio
import socket
import uuid
from contextlib import asynccontextmanager

import pytest
import uvicorn
from fastapi.responses import PlainTextResponse
from httpx import AsyncClient
from sqlalchemy import delete

from app.main import create_app
from app.models.workspace import Workspace
from app.routers.dependencies import CurrentWorkspace, Session
from app.services.workspaces import get_workspace
from tests.conftest import JWKS, bearer, make_token

# Far more than the buffers between the two ends hold, so sending cannot finish.
LARGE_REPLY = "x" * 20_000_000


async def eventually(done) -> None:
    """Look again and again, as neither the server nor the route can tell when it is ready."""
    async with asyncio.timeout(5):
        while not done():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


@asynccontextmanager
async def serve(app):
    """The app behind a real server on a free local port."""
    listener = socket.create_server(("127.0.0.1", 0))
    config = uvicorn.Config(app, log_config=None, ws="none", timeout_graceful_shutdown=2)
    server = uvicorn.Server(config)
    running = asyncio.create_task(server.serve(sockets=[listener]))
    try:
        await eventually(lambda: server.started)
        yield listener.getsockname()[1]
    finally:
        server.should_exit = True
        await running
        listener.close()


@pytest.fixture
async def tiny_pool_app(settings):
    """An app with a single database connection, and a route with a very large reply."""
    tiny = {"db_pool_size": 1, "db_max_overflow": 0, "db_pool_timeout_seconds": 0.5}
    app = create_app(settings.model_copy(update=tiny))
    app.state.signing_keys.client.fetch_data = lambda: JWKS
    app.state.large_replies = 0

    @app.get("/test/large", response_class=PlainTextResponse)
    async def large(workspace: CurrentWorkspace, session: Session):
        await get_workspace(session, workspace.owner_user_id)
        app.state.large_replies += 1
        return LARGE_REPLY

    return app


async def test_unread_replies_do_not_block_other_requests(tiny_pool_app):
    app, user_id = tiny_pool_app, uuid.uuid4()
    login = bearer(make_token(user_id))
    stalled = []
    async with serve(app) as port:
        try:
            url = f"http://127.0.0.1:{port}"
            async with AsyncClient(base_url=url, headers=login, trust_env=False) as client:
                body = {"business_name": "Slow", "currency": "INR"}
                (await client.post("/workspaces", json=body)).raise_for_status()

                request = "GET /test/large HTTP/1.1\r\nHost: api.test\r\n"
                request += f"Authorization: {login['Authorization']}\r\n\r\n"
                for count in (1, 2, 3):
                    reader, writer = await asyncio.open_connection("127.0.0.1", port, limit=1024)
                    stalled.append(writer)
                    # The server hands over the first reply whole. The second has to wait
                    # for the client to read, which it never does.
                    writer.write(request.encode() * 2)
                    assert await reader.readline() == b"HTTP/1.1 200 OK\r\n"
                    await eventually(lambda: app.state.large_replies == count * 2)  # noqa: B023

                replies = [await client.get(path) for path in ("/workspaces/me", "/ready")]
                assert [reply.status_code for reply in replies] == [200, 200]
        finally:
            for writer in stalled:
                writer.transport.abort()
            async with app.state.sessions() as session:
                await session.execute(delete(Workspace).where(Workspace.owner_user_id == user_id))
                await session.commit()
