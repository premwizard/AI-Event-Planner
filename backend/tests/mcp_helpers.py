"""Calls the assistant's tools the way the assistant does: through a client of the MCP server."""

import json
import uuid

from mcp import Client

from app.mcp_server.scope import ToolScope
from app.mcp_server.server import build_server
from app.models import Event
from tests.ai.fake_embedder import FakeEmbedder
from tests.proposal_helpers import add_run


async def scope_for(sessions, event_id: str, **changes) -> ToolScope:
    """The scope of a new question about this event."""
    async with sessions() as session:
        run_id = await add_run(session, event_id)
        event = await session.get(Event, uuid.UUID(event_id))
        values = {"workspace_id": event.workspace_id, "event_id": event.id, "run_id": run_id}
    return ToolScope(**{"sessions": sessions, "embedder": FakeEmbedder()} | values | changes)


async def call(scope: ToolScope, tool: str, **arguments) -> tuple[bool, str]:
    """Whether the call was refused, and the text the model gets."""
    async with Client(build_server(scope)) as client:
        result = await client.call_tool(tool, arguments)
    [content] = result.content
    return bool(result.is_error), content.text


async def read(scope: ToolScope, tool: str, **arguments) -> dict:
    refused, text = await call(scope, tool, **arguments)
    assert not refused, text
    assert len(text) <= 6000
    return json.loads(text)


async def refusal_of(scope: ToolScope, tool: str, **arguments) -> str:
    refused, text = await call(scope, tool, **arguments)
    assert refused, text
    return text
