"""Gives the model the tools of our MCP server. The only file that uses LangChain's MCP part."""

import warnings
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from langchain_core.tools import BaseTool

from app.mcp_server.scope import ToolScope
from app.mcp_server.server import build_server

with warnings.catch_warnings():
    # It is in beta. pyproject.toml limits its version.
    warnings.simplefilter("ignore")
    from langchain.mcp import MCPAdapter


@asynccontextmanager
async def open_tools(scope: ToolScope) -> AsyncIterator[list[BaseTool]]:
    """One connection for the whole answer. Nothing leaves this process."""
    async with MCPAdapter(build_server(scope)) as adapter:
        yield await adapter.list_tools()
