"""Everything the model reads of a tool: its description and its results."""

import json
from collections.abc import Callable

from mcp.server import MCPServer

# Of one result, so that a few of them do not fill the model's memory.
MAX_CHARACTERS = 6000


def add_tool(server: MCPServer, tool: Callable) -> None:
    """The docstring is what the model reads, so its line breaks and indents are taken out."""
    # With structured output each result would be sent twice.
    server.tool(description=" ".join(tool.__doc__.split()), structured_output=False)(tool)


def shorten(text: str, limit: int) -> str:
    return text if len(text) <= limit else f"{text[:limit].rstrip()} (cut)"


def as_text(data: dict) -> str:
    # Indian scripts stay readable, and take less room. Quotes inside a text are escaped, so
    # the text of a document cannot pass for another part of the result.
    return json.dumps(data, ensure_ascii=False)


def fits(data: dict) -> bool:
    return len(as_text(data)) <= MAX_CHARACTERS


def fit(data: dict, name: str) -> dict:
    """Leaves out the last entries of the list `name` until everything fits, and says so."""
    fitted, entries = data, data[name]
    shown = len(entries)
    while not fits(fitted) and shown:
        shown -= 1
        words = name.replace("_", " ")
        cut = f"Only the first {shown} {words} are shown. The rest did not fit."
        fitted = {"cut": cut} | data | {name: entries[:shown]}
    return fitted
