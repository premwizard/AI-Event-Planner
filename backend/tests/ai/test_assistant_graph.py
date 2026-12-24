"""The graph alone, with plain tools and a prepared model."""

import pytest
from langchain_core.exceptions import ModelAuthenticationError, ModelRateLimitError
from langchain_core.messages import AIMessageChunk
from langchain_core.messages.tool import tool_call_chunk
from langchain_core.tools import ToolException, tool
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command

from app.ai import assistant_graph
from app.ai.assistant_graph import MAX_ANSWER, MAX_CALLS, MAX_ROUNDS, build_graph
from app.ai.models import AIError
from tests.ai.fake_chat import SEARCH, SUMMARY, TASK, FakeChat, calls

CONFIG = {"configurable": {"thread_id": "one"}}
BUSY = ModelRateLimitError("429 private")


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(assistant_graph, "RETRY_AFTER_SECONDS", 0)


class Tools:
    def __init__(self):
        self.used = []

        @tool
        async def search_documents(query: str) -> str:
            """Searches."""
            self.used.append(query)
            return "[1] Half is due."

        @tool
        async def event_summary() -> str:
            """Fails."""
            raise RuntimeError("private")

        @tool
        async def propose_task(title: str, due_date: str) -> str:
            """Suggests."""
            if title == "refused":
                raise ToolException("no")
            self.used.append(title)
            return "stored"

        propose_task.handle_tool_error = True
        self.all = [search_documents, event_summary, propose_task]


async def run(chat, tools=None, checkpointer=None) -> list[dict]:
    graph = build_graph(chat, (tools or Tools()).all, checkpointer or InMemorySaver())
    start = {"messages": [("human", "When?")]}
    stream = graph.astream(start, CONFIG, stream_mode="custom", durability="exit")
    return [update async for update in stream]


def kinds(updates) -> list[str]:
    return [update["type"] for update in updates]


async def test_an_answer_without_tools():
    chat = FakeChat(["Half", " now"])
    assert kinds(await run(chat)) == ["request", "text", "text", "finished"]
    assert chat.tools == [["search_documents", "event_summary", "propose_task"]]


async def test_tools_run_and_their_results_go_back_to_the_model():
    chat, tools = FakeChat(calls(SEARCH, text="Let me look"), "Half [1]"), Tools()
    updates = await run(chat, tools)
    assert kinds(updates) == ["request", "text", "tool", "result", "request", "text", "finished"]
    assert tools.used == ["deposit"]
    result = chat.prompts[1][-1]
    assert (result.text, result.status, result.tool_call_id) == (
        "[1] Half is due.",
        "success",
        "call-0",
    )


async def test_after_six_rounds_comes_one_last_request_without_tools():
    chat = FakeChat(*[calls(SEARCH)] * MAX_ROUNDS, "This is what I found")
    tools = Tools()
    await run(chat, tools)
    assert (len(tools.used), len(chat.prompts)) == (6, 7)
    assert [bool(names) for names in chat.tools] == [True] * 6 + [False]
    assert chat.prompts[-1][0].text != chat.prompts[0][0].text


async def test_tools_asked_for_in_the_last_request_are_not_run():
    tools = Tools()
    await run(FakeChat(calls(SEARCH, text="More")), tools)
    assert len(tools.used) == MAX_ROUNDS


async def test_a_failing_an_unknown_and_a_surplus_tool_are_explained(caplog):
    chat = FakeChat(calls(SUMMARY, ("made_up", "{}"), *[SEARCH] * MAX_CALLS), "Sorry")
    tools = Tools()
    updates = await run(chat, tools)
    results = chat.prompts[1][-(MAX_CALLS + 2) :]
    assert [result.status for result in results] == ["error"] * 2 + ["success"] * 3 + ["error"] * 2
    assert results[0].text == "This did not work"
    assert len(tools.used) == 3
    assert {"type": "result", "tool": "event_summary", "worked": False} in updates
    assert "private" not in caplog.text + str(results)


async def test_a_suggestion_pauses_and_the_end_needs_no_model():
    saver, tools = InMemorySaver(), Tools()
    chat = FakeChat(calls(TASK, SEARCH, text="I suggest this."))
    updates = await run(chat, tools, saver)
    assert updates[-1] == {"type": "waiting"}
    assert len(chat.prompts) == 1

    # As after a restart: another graph, without a model or tools.
    later = build_graph(None, [], saver)
    assert (await later.aget_state(CONFIG)).next == ("wait_for_planner",)
    for _ in range(2):
        await later.ainvoke(Command(resume=True), CONFIG, durability="exit")
        assert (await later.aget_state(CONFIG)).next == ()
    assert tools.used == ["Pay the deposit", "deposit"]


REFUSED = ("propose_task", '{"title": "refused", "due_date": ""}')


async def test_a_refused_suggestion_does_not_pause():
    updates = await run(FakeChat(calls(REFUSED), "That was refused."))
    assert "waiting" not in kinds(updates)


async def test_the_model_hears_of_a_refusal_before_the_pause():
    chat = FakeChat(calls(TASK, REFUSED, text="I suggest both."), "Only the task.")
    updates = await run(chat)
    assert [result.status for result in chat.prompts[1][-2:]] == ["success", "error"]
    assert (kinds(updates)[-2:], len(chat.prompts)) == (["text", "waiting"], 2)


async def test_a_corrected_suggestion_pauses_at_once():
    other = ("propose_task", '{"title": "Call", "due_date": ""}')
    chat = FakeChat(calls(TASK, REFUSED), calls(SEARCH), calls(other), "Never asked for")
    updates = await run(chat)
    assert (updates[-1], len(chat.prompts)) == ({"type": "waiting"}, 3)


async def test_refusals_for_ever_still_end_as_waiting():
    chat = FakeChat(calls(TASK, REFUSED))
    updates = await run(chat)
    assert (updates[-1], len(chat.prompts)) == ({"type": "waiting"}, MAX_ROUNDS + 1)


async def test_a_waiting_graph_keeps_no_texts():
    for answers in ([calls(SEARCH), calls(TASK)], [calls(SEARCH, TASK, REFUSED), "Only that."]):
        saver = InMemorySaver()
        await run(FakeChat(*answers), checkpointer=saver)
        kept = repr((dict(saver.storage), dict(saver.writes), dict(saver.blobs)))
        assert "wait_for_planner" in kept
        for private in ("Half is due", "deposit", "When?"):
            assert private not in kept


async def test_a_busy_service_gets_one_more_try():
    chat = FakeChat([BUSY], "Half")
    assert kinds(await run(chat)) == ["request", "text", "finished"]
    assert len(chat.prompts) == 2


@pytest.mark.parametrize(
    "answers,requests,code",
    [
        ([[BUSY]], 2, "ai_busy"),
        # The one try is for the whole answer.
        ([[BUSY], calls(SEARCH), [BUSY]], 3, "ai_busy"),
        # Some text was shown already.
        ([["Half", BUSY]], 1, "ai_busy"),
        ([[ModelAuthenticationError("key private")]], 1, "ai_refused"),
        ([[]], 1, "ai_unreadable"),
    ],
)
async def test_failures(answers, requests, code, caplog):
    chat = FakeChat(*answers)
    with pytest.raises(AIError) as raised:
        await run(chat)
    assert (raised.value.code, len(chat.prompts)) == (code, requests)
    assert raised.value.__context__ is None and raised.value.__cause__ is None
    assert "private" not in caplog.text


def ending(reason: str, **more) -> list[AIMessageChunk]:
    names = {"finish_reason": reason} | more
    return [AIMessageChunk("Half is"), AIMessageChunk(" due", response_metadata=names)]


@pytest.mark.parametrize(
    "answer,code",
    [
        (ending("MAX_TOKENS", normalized_finish_reason="length"), "ai_cut_off"),
        (ending("SAFETY", normalized_finish_reason="refusal"), "ai_cut_off"),
        (ending("MAX_TOKENS"), "ai_cut_off"),
        (["x" * 1000] * (MAX_ANSWER // 1000 + 1), "ai_cut_off"),
        (
            [
                AIMessageChunk("Let me look"),
                AIMessageChunk(
                    "", tool_call_chunks=[tool_call_chunk(name="search_documents", args="query: x")]
                ),
            ],
            "ai_unreadable",
        ),
    ],
)
async def test_an_unfinished_answer_is_a_failure(answer, code):
    chat = FakeChat(answer)
    with pytest.raises(AIError) as raised:
        await run(chat)
    assert (raised.value.code, len(chat.prompts)) == (code, 1)
    assert chat.ended.is_set()


@pytest.mark.parametrize(
    "answer",
    [
        ending("STOP", normalized_finish_reason="stop"),
        ending("STOP"),
        # Some services repeat it in every piece, which LangChain joins to "STOPSTOP".
        [*ending("STOP"), *ending("STOP")],
    ],
)
async def test_a_normal_end_is_no_failure(answer):
    assert kinds(await run(FakeChat(answer)))[-1] == "finished"
