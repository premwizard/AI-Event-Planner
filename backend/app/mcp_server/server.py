"""One MCP server for each question, tied to the event the question is about."""

import logging
from typing import Any

from mcp.server import MCPServer
from mcp.types import CallToolResult, TextContent
from pydantic import ValidationError

from app.core.errors import AppError
from app.core.logging import log_crash
from app.mcp_server.read_tools import add_read_tools
from app.mcp_server.scope import ToolScope
from app.mcp_server.write_tools import add_write_tools

FAILED = "This did not work"


class QuietServer(MCPServer):
    """Answers every failure itself. The library would put its message into the logs."""

    async def call_tool(
        self, name: str, arguments: dict[str, Any], context: Any = None
    ) -> CallToolResult:
        try:
            return await super().call_tool(name, arguments, context)
        except Exception as error:
            text = _explain(error)
        return CallToolResult(content=[TextContent(type="text", text=text)], is_error=True)


def _explain(error: Exception) -> str:
    """What the model is told. The library wraps what a tool raised, which is then the cause."""
    cause = error.__cause__
    if isinstance(cause, AppError):
        return cause.message
    # Checked by the type, because a mistake in our own data must not be explained.
    if isinstance(cause, ValidationError) and _is_about_arguments(cause):
        return "; ".join(
            f"{'.'.join(str(part) for part in item['loc'])}: {item['msg']}"
            for item in cause.errors(include_url=False, include_input=False)
        )
    if cause is not None:
        # The type and the place in the code, without the message.
        log_crash({}, cause)
    return FAILED


def _is_about_arguments(error: ValidationError) -> bool:
    # The library names the model it makes from a tool's arguments like this.
    return error.title.endswith("Arguments")


def silence_libraries() -> None:
    """Both write private text into their logs, and fastmcp sets its own up when imported."""
    for name in ("mcp", "fastmcp"):
        logger = logging.getLogger(name)
        logger.handlers = [logging.NullHandler()]
        logger.propagate = False
        # Loggers below take their level from here.
        logger.setLevel(logging.CRITICAL + 1)


def build_server(scope: ToolScope) -> MCPServer:
    # Without a level the library leaves the logging of the whole process alone.
    server = QuietServer("event-planner", log_level=None)
    # For each question, as fastmcp may have been imported since the last one.
    silence_libraries()
    add_read_tools(server, scope)
    add_write_tools(server, scope)
    return server
