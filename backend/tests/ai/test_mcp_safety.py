"""What the assistant's tools refuse, whatever the model or a document asks for."""

import logging
import uuid

import pytest
from mcp import Client

from app.mcp_server.server import build_server
from tests.factories import create_event
from tests.mcp_helpers import call, read, refusal_of, scope_for
from tests.quote_helpers import add_contract, add_quote

TOOLS = {
    "event_summary": [],
    "budget": [],
    "compare_quotes": ["category"],
    "similar_events": [],
    "search_documents": ["query"],
    "propose_task": ["title", "due_date"],
    "propose_message": ["recipient", "body"],
    "propose_quote": ["quote_id"],
}
SECRET = "Meera pays 45,000 in cash"


@pytest.fixture
async def scope(session_factory, event):
    return await scope_for(session_factory, event.id)


@pytest.fixture
def log_lines():
    """Everything logged anywhere, also by loggers that do not pass their lines on."""
    lines = []

    class Collect(logging.Handler):
        def emit(self, record):
            lines.append(logging.Formatter().format(record) + str(getattr(record, "stack", "")))

    handler = Collect()
    names = ["", "mcp", "fastmcp"]
    loggers = [logging.getLogger(name) for name in names]
    for logger in loggers:
        logger.addHandler(handler)
    yield lines
    for logger in loggers:
        logger.removeHandler(handler)


async def test_the_tools_and_their_arguments(scope):
    """No tool approves, deletes, sends or moves anything, and none takes an id of the scope."""
    async with Client(build_server(scope)) as client:
        tools = (await client.list_tools()).tools
    assert {tool.name: list(tool.input_schema["properties"]) for tool in tools} == TOOLS
    for tool in tools:
        for name in tool.input_schema["properties"]:
            assert not {"workspace", "event", "run"} & set(name.split("_"))
        if tool.name.startswith("propose"):
            assert "only suggests" in tool.description
    described = {tool.name: tool.description for tool in tools}
    assert "English or Hindi script" in described["search_documents"]
    category = next(tool for tool in tools if tool.name == "compare_quotes").input_schema
    assert "catering" in str(category)


async def test_made_up_ids_change_nothing(planner_client, other_planner_client, scope):
    other = await create_event(other_planner_client, name="Private party")
    made_up = {"event_id": other["id"], "workspace_id": str(uuid.uuid4()), "run_id": "1"}
    found = await read(scope, "event_summary", **made_up)
    assert found["name"] == "Meera and Ravi"
    await read(scope, "propose_task", title="Call", **made_up)
    r = await other_planner_client.get(f"/events/{other['id']}/tasks?limit=100")
    assert "Call" not in r.text


async def test_quotes_and_documents_of_others_stay_unknown(
    planner_client, other_planner_client, app, scope
):
    foreign = await create_event(other_planner_client)
    sibling = await create_event(planner_client)
    unknown = await refusal_of(scope, "propose_quote", quote_id=str(uuid.uuid4()))
    assert unknown == "Vendor quote not found"
    for client, other in [(other_planner_client, foreign), (planner_client, sibling)]:
        quote = await add_quote(client, other["id"])
        await add_contract(app, client, other["id"], "The deposit is due.", scope.embedder)
        assert await refusal_of(scope, "propose_quote", quote_id=quote["id"]) == unknown
    assert (await read(scope, "compare_quotes", category="catering"))["quotes"] == []
    assert (await read(scope, "search_documents", query="deposit"))["passages"] == []


async def test_a_scope_that_does_not_fit_together_reads_nothing(
    other_planner_client, session_factory, scope
):
    foreign = await create_event(other_planner_client)
    wrong = await scope_for(session_factory, foreign["id"], workspace_id=scope.workspace_id)
    calls = [
        ("event_summary", {}),
        ("budget", {}),
        ("compare_quotes", {"category": "catering"}),
        ("similar_events", {}),
        ("search_documents", {"query": "deposit"}),
        ("propose_task", {"title": "Call"}),
    ]
    for tool, arguments in calls:
        assert await refusal_of(wrong, tool, **arguments) == "Event not found"


async def test_a_draft_is_refused_with_its_reason(planner_client, event, scope):
    quote = await add_quote(planner_client, event.id, confirm=False)
    text = await refusal_of(scope, "propose_quote", quote_id=quote["id"])
    assert text == "Check and confirm this quote first"


@pytest.mark.parametrize(
    "tool,arguments,named",
    [
        ("compare_quotes", {"category": "food"}, "category: "),
        ("compare_quotes", {}, "category: "),
        ("propose_quote", {"quote_id": "Saffron Table"}, "quote_id: "),
        ("propose_task", {"title": "Call", "due_date": "next week"}, "due_date: "),
        ("propose_task", {"title": " "}, "title: "),
        ("propose_message", {"recipient": "Asha", "body": "x" * 4001}, "body: "),
        ("propose_message", {"recipient": "Asha", "body": " \n "}, "body: "),
        ("search_documents", {"query": "x"}, "query: "),
    ],
)
async def test_a_wrong_argument_is_named(scope, log_lines, tool, arguments, named):
    text = await refusal_of(scope, tool, **arguments)
    assert text.startswith(named)
    # One plain line, without the library's own additions.
    assert "\n" not in text and "http" not in text
    assert log_lines == []


async def test_a_crash_tells_nobody_private_things(monkeypatch, scope, log_lines, capfd):
    async def crash(*arguments, **more):
        raise RuntimeError(SECRET)

    monkeypatch.setattr("app.mcp_server.read_tools.search_passages", crash)
    assert await call(scope, "search_documents", query=SECRET) == (True, "This did not work")
    # Our own line has the type of the error and where it was, and nothing else.
    [line] = log_lines
    assert "search_passages" in line
    assert SECRET not in line
    output = capfd.readouterr()
    assert SECRET not in output.out + output.err


async def test_a_refusal_leaves_no_line_in_the_logs(scope, log_lines):
    await refusal_of(scope, "propose_quote", quote_id=str(uuid.uuid4()))
    assert await call(scope, "approve_everything", note=SECRET) == (True, "This did not work")
    assert log_lines == []


async def test_the_libraries_stay_silent_after_setting_up_their_logs(scope, log_lines):
    # Importing fastmcp gives its logger a handler of its own.
    import fastmcp  # noqa: F401

    build_server(scope)
    for name in ("mcp.server.mcpserver.server", "fastmcp.client"):
        logger = logging.getLogger(name)
        assert not logger.isEnabledFor(logging.CRITICAL)
        logger.error(SECRET)
    assert log_lines == []
