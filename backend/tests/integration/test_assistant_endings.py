"""How answers end when something goes wrong late, and what is left of them."""

import asyncio
import uuid
from dataclasses import replace

import pytest
from langchain_core.exceptions import ModelRateLimitError
from langchain_core.messages import AIMessageChunk
from langgraph.checkpoint.memory import InMemorySaver
from sqlalchemy import select, text

from app.ai import assistant_graph
from app.ai.assistant_answer import AssistantParts, finish_waiting_run
from app.main import create_app
from app.models import AssistantRun
from tests.ai.fake_chat import SEARCH, SUMMARY, TASK, FakeChat, calls
from tests.assistant_helpers import ask, look, use_chat
from tests.integration.test_slow_clients import eventually
from tests.integration.test_streaming import give, open_question, planner_at, stored, tiny
from tests.locks import wait_for_waiters
from tests.proposal_helpers import approve
from tests.quote_helpers import add_contract

__all__ = ["tiny"]
BUSY = ModelRateLimitError("429")
WRONG_QUOTE = ("propose_quote", f'{{"quote_id": "{uuid.uuid4()}"}}')


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(assistant_graph, "RETRY_AFTER_SECONDS", 0)


class BrokenSaver(InMemorySaver):
    async def aput(self, *args, **kwargs):
        raise RuntimeError("private")

    async def adelete_thread(self, thread_id):
        raise RuntimeError("private")


async def end_of(client, event_id) -> tuple[str, dict]:
    name, data = (await ask(client, event_id))[-1]
    return name, data["run"]


async def test_the_model_is_told_that_passages_may_not_answer(app, planner_client, event):
    await add_contract(app, planner_client, event.id, "The deposit is half of the price.")
    chat = FakeChat(calls(SEARCH), "Half [1]")
    use_chat(app, chat)
    await ask(planner_client, event.id)
    system, result = chat.prompts[1][0].text, chat.prompts[1][-1].text
    for told in (system, result):
        assert "even when none answers" in told and "once more in other words" in told
    assert "square brackets" in system.lower()


async def test_a_cut_off_answer_is_explained(app, planner_client, event):
    cut = AIMessageChunk("The deposit is ha", response_metadata={"finish_reason": "MAX_TOKENS"})
    use_chat(app, FakeChat([cut]))
    name, run = await end_of(planner_client, event.id)
    assert (name, run["answer"], run["failure"]["code"]) == ("failed", None, "ai_cut_off")
    assert "cut off" in run["failure"]["message"]


async def test_an_answer_does_not_need_its_graph(app, planner_client, event, caplog):
    use_chat(app, FakeChat("Yes"), checkpointer=BrokenSaver())
    name, run = await end_of(planner_client, event.id)
    assert (name, run["answer"]) == ("done", "Yes")
    assert "RuntimeError" in repr([record.__dict__ for record in caplog.records])
    assert "private" not in caplog.text


async def test_a_waiting_run_needs_its_graph(app, planner_client, event):
    use_chat(app, FakeChat(calls(TASK)), checkpointer=BrokenSaver())
    name, run = await end_of(planner_client, event.id)
    assert (name, run["failure"]["code"], len(run["proposals"])) == ("failed", "stopped", 1)
    assert (await approve(planner_client, run["proposals"][0])).status_code == 200


async def test_a_partly_refused_round_waits_with_the_corrected_text(app, planner_client, event):
    chat = FakeChat(calls(TASK, WRONG_QUOTE, text="I suggest both."), "Only the task.")
    use_chat(app, chat)
    name, run = await end_of(planner_client, event.id)
    assert (name, run["status"], run["answer"]) == ("done", "waiting", "Only the task.")
    assert len(run["proposals"]) == 1
    await approve(planner_client, run["proposals"][0])
    assert (await look(planner_client, event.id))["runs"][0]["status"] == "done"
    assert len(chat.prompts) == 2


async def test_a_graph_that_is_gone_is_not_started_again(caplog):
    # Two decisions at once: the other one has just ended the run and deleted its graph.
    saver = InMemorySaver()
    run_id = uuid.uuid4()
    await finish_waiting_run(AssistantParts(None, saver), run_id)
    assert await saver.aget_tuple({"configurable": {"thread_id": str(run_id)}}) is None
    assert not caplog.records


async def test_a_suggestion_survives_a_failure_after_it(app, planner_client, event):
    use_chat(app, FakeChat(calls(TASK, WRONG_QUOTE), [BUSY]))
    name, run = await end_of(planner_client, event.id)
    assert (name, run["failure"]["code"]) == ("failed", "ai_busy")
    use_chat(app, FakeChat("Yes"))
    await ask(planner_client, event.id)
    [failed, _] = (await look(planner_client, event.id))["runs"]
    assert failed["proposals"] == run["proposals"] and failed["id"] == run["id"]
    assert (await approve(planner_client, failed["proposals"][0])).status_code == 200


async def test_text_before_an_unknown_tool_is_dropped(app, planner_client, event):
    use_chat(app, FakeChat(calls(("made_up", "{}"), text="Hm."), "Final."))
    events = await ask(planner_client, event.id)
    assert [name for name, _ in events] == ["started", "text", "step", "text", "done"]
    # The panel shows "Checking the event" for every name but the search.
    assert events[2][1] == {"tool": "", "documents": 0}
    # A known tool has already dropped it.
    use_chat(app, FakeChat(calls(SUMMARY, text="Hm."), "Final."))
    names = [name for name, _ in await ask(planner_client, event.id)]
    assert names == ["started", "text", "step", "text", "done"]


async def test_a_closed_tab_while_a_failure_is_saved(tiny, settings):
    other = create_app(settings)
    async with planner_at(tiny) as (client, first, _):
        go_on = asyncio.Event()

        class Busy(FakeChat):
            async def stream(self, messages, tools):
                self.hanging.set()
                await go_on.wait()
                raise BUSY
                yield

        chat = Busy()
        tiny.state.assistant = replace(tiny.state.assistant, model=chat)
        async with other.state.sessions() as holder:
            async with open_question(client, first) as pieces:
                await anext(pieces)
                await asyncio.wait_for(chat.hanging.wait(), 5)
                await holder.execute(text("SELECT id FROM assistant_runs FOR UPDATE"))
                go_on.set()
                await wait_for_waiters(other, 1)
            # Long enough for the server to notice. The second try then waits for the row too.
            await asyncio.sleep(0.2)
            await holder.rollback()
        await eventually(lambda: tiny.state.answers._free == 1)
        assert await stored(tiny) == [("failed", "ai_busy")]
        give(tiny, "Yes")
        assert (await ask(client, first))[-1][0] == "done"
    await other.state.engine.dispose()


async def saved_graph(app) -> str:
    """Everything the checkpointer has stored, as text."""
    async with app.state.sessions() as session:
        return "".join(
            [
                str((await session.execute(text(f"SELECT * FROM assistant.{table}"))).all())
                for table in ("checkpoints", "checkpoint_blobs", "checkpoint_writes")
            ]
        )


async def test_nothing_is_kept_of_an_ended_run(tiny):
    async with planner_at(tiny) as (client, first, _):
        for answers, status in (
            (["Yes"], "done"),
            ([["Half", BUSY]], "failed"),
            ([calls(SUMMARY), calls(TASK)], "waiting"),
        ):
            give(tiny, *answers)
            _, run = await end_of(client, first)
            kept = await saved_graph(tiny)
            assert (run["status"], run["id"] in kept) == (status, status == "waiting")
            # What a tool told the model: the name of the event.
            assert "Meera" not in kept
        await approve(client, run["proposals"][0])
        assert run["id"] not in await saved_graph(tiny)
        async with tiny.state.sessions() as session:
            query = select(AssistantRun.status).where(AssistantRun.id == uuid.UUID(run["id"]))
            assert await session.scalar(query) == "done"
