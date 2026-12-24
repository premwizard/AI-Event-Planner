"""Questions from the request to the stored answer, with the real tools and a prepared model."""

import logging
import uuid

import pytest
from langchain_core.exceptions import ModelRateLimitError
from langsmith import utils
from sqlalchemy import delete, select, update

from app.ai import assistant_graph
from app.ai.assistant_prompts import NOT_FOUND, SUGGESTED
from app.models import AssistantRun, Document
from tests.ai.fake_chat import SEARCH, SUMMARY, TASK, FakeChat, Hang, calls
from tests.assistant_helpers import ask, look, use_chat
from tests.factories import create_event
from tests.proposal_helpers import approve, reject, titles
from tests.quote_helpers import add_contract

CONTRACT = "The deposit is half of the price."
BUSY = ModelRateLimitError("429 private")


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(assistant_graph, "RETRY_AFTER_SECONDS", 0)


@pytest.fixture
async def contract(app, planner_client, event) -> str:
    return await add_contract(app, planner_client, event.id, CONTRACT)


def names(events) -> list[str]:
    return [name for name, _ in events]


async def test_an_answer_with_a_source(app, planner_client, event, contract):
    use_chat(app, FakeChat(calls(SEARCH, text="Let me see"), ["Half [", "1] is due [7]."]))
    events = await ask(planner_client, event.id)
    assert names(events) == ["started", "text", "step", "text", "text", "done"]
    assert events[2][1] == {"tool": "search_documents", "documents": 1}
    run = events[-1][1]["run"]
    assert (run["id"], run["status"]) == (events[0][1]["run_id"], "done")
    assert (run["answer"], run["failure"]) == ("Half is due.", None)
    source = {"document_id": contract, "filename": "contract.txt", "page": 1, "heading": None}
    # Number 7 was never shown to the model.
    assert run["sources"] == [source | {"quote": CONTRACT}]
    shown = await look(planner_client, event.id)
    assert shown == {"ready": True, "documents": 1, "runs": [run]}


async def test_empty_searches_give_the_fixed_sentence(app, planner_client, event, contract):
    nothing = ("search_documents", '{"query": "helicopter"}')
    chat = FakeChat(calls(nothing), calls(nothing), "It is surely included [1].")
    use_chat(app, chat)
    events = await ask(planner_client, event.id)
    assert "text" not in names(events)
    run = events[-1][1]["run"]
    assert (run["answer"], run["sources"]) == (NOT_FOUND, [])


async def test_another_tool_may_answer_what_the_documents_do_not(app, planner_client, event):
    use_chat(app, FakeChat(calls(SEARCH, SUMMARY), "It has 150 guests."))
    assert (await ask(planner_client, event.id))[-1][1]["run"]["answer"] == "It has 150 guests."


async def test_a_suggestion_waits_and_is_approved(app, planner_client, event):
    chat = FakeChat(calls(TASK, text="I can add this."))
    use_chat(app, chat)
    run = (await ask(planner_client, event.id))[-1][1]["run"]
    assert (run["status"], run["answer"]) == ("waiting", "I can add this.")
    [proposal] = run["proposals"]
    assert (await approve(planner_client, proposal)).status_code == 200
    assert "Pay the deposit" in await titles(planner_client, event.id)
    [stored] = (await look(planner_client, event.id))["runs"]
    assert (stored["status"], stored["proposals"][0]["status"]) == ("done", "approved")
    # Approving needed no further request.
    assert len(chat.prompts) == 1


async def status_of(app, run_id) -> str:
    async with app.state.test_sessions() as session:
        query = select(AssistantRun.status).where(AssistantRun.id == uuid.UUID(run_id))
        return await session.scalar(query)


async def test_the_run_waits_for_the_last_decision(app, planner_client, event):
    other = ("propose_task", '{"title": "Call the hall"}')
    use_chat(app, FakeChat(calls(TASK, other)))
    run = (await ask(planner_client, event.id))[-1][1]["run"]
    assert run["answer"] == SUGGESTED
    first, second = run["proposals"]
    await approve(planner_client, first)
    assert await status_of(app, run["id"]) == "waiting"
    await reject(planner_client, second)
    assert await status_of(app, run["id"]) == "done"


async def test_a_decision_stands_without_model_and_checkpointer(app, planner_client, event, caplog):
    use_chat(app, FakeChat(calls(TASK)))
    run = (await ask(planner_client, event.id))[-1][1]["run"]
    use_chat(app, None, checkpointer=None)
    r = await approve(planner_client, run["proposals"][0])
    assert (r.status_code, r.json()["status"]) == (200, "approved")
    assert "Pay the deposit" in await titles(planner_client, event.id)
    assert await status_of(app, run["id"]) == "waiting"
    assert "unhandled error" in caplog.text
    # The screen does not have to wait for the cleanup.
    shown = await look(planner_client, event.id)
    assert (shown["ready"], shown["runs"][0]["status"]) == (False, "done")


async def test_the_model_hears_of_earlier_answers_and_decisions(app, planner_client, event):
    chat = FakeChat(calls(TASK, text="First answer"), "Later answer")
    use_chat(app, chat)
    run = (await ask(planner_client, event.id, "First question"))[-1][1]["run"]
    await approve(planner_client, run["proposals"][0])
    for number in range(7):
        await ask(planner_client, event.id, f"Question {number}")
    _, *second = chat.prompts[1]
    assert [message.text for message in second[:2]] == ["First question", "First answer"]
    assert "Pay the deposit" in second[2].text and "approved" in second[2].text
    # Six questions with their answers, then the new one. No results of tools.
    _, *last = chat.prompts[-1]
    assert [message.type for message in last] == ["human", "ai"] * 6 + ["human"]
    assert last[0].text == "Question 0"


async def test_the_model_hears_nothing_of_other_events(app, planner_client, event):
    chat = FakeChat("Yes")
    use_chat(app, chat)
    await ask(planner_client, event.id, "Private to this event")
    other = await create_event(planner_client)
    await ask(planner_client, other["id"], "New")
    assert [message.text for message in chat.prompts[-1][1:]] == ["New"]


async def test_when_requests_run_out(app, planner_client, event):
    chat = FakeChat(calls(TASK), "ok", ["Half", BUSY])
    use_chat(app, chat)
    kept = (await ask(planner_client, event.id, "Suggest"))[-1][1]["run"]
    await ask(planner_client, event.id, "Fine")
    events = await ask(planner_client, event.id, "Fails")
    name, data = events[-1]
    assert (name, data["run"]["status"], data["run"]["answer"]) == ("failed", "failed", None)
    assert data["run"]["failure"]["code"] == "ai_busy"
    shown = [run["question"] for run in (await look(planner_client, event.id))["runs"]]
    assert shown == ["Suggest", "Fine", "Fails"]
    assert (await approve(planner_client, kept["proposals"][0])).status_code == 200
    # The next question takes the place of the failed one.
    chat.answers = ["Yes"]
    await ask(planner_client, event.id, "Again")
    shown = [run["question"] for run in (await look(planner_client, event.id))["runs"]]
    assert shown == ["Suggest", "Fine", "Again"]


async def test_a_failed_run_with_a_suggestion_stays(app, planner_client, event):
    use_chat(app, FakeChat(calls(TASK)))
    run = (await ask(planner_client, event.id))[-1][1]["run"]
    async with app.state.test_sessions() as session:
        await session.execute(update(AssistantRun).values(status="failed", failure="stopped"))
        await session.commit()
    use_chat(app, FakeChat("Yes"))
    await ask(planner_client, event.id)
    runs = (await look(planner_client, event.id))["runs"]
    assert [one["id"] for one in runs][0] == run["id"] and len(runs) == 2
    assert (await approve(planner_client, runs[0]["proposals"][0])).status_code == 200


@pytest.mark.parametrize("answer", ["", " [1] "])
async def test_an_answer_without_words_is_a_failure(app, planner_client, event, answer):
    use_chat(app, FakeChat(answer))
    name, data = (await ask(planner_client, event.id))[-1]
    assert (name, data["run"]["failure"]["code"]) == ("failed", "ai_unreadable")


async def test_a_slow_model_is_ended(app, planner_client, event):
    chat = FakeChat(["Half", Hang])
    use_chat(app, chat, timeout_seconds=0.3)
    name, data = (await ask(planner_client, event.id))[-1]
    assert (name, data["run"]["failure"]["code"]) == ("failed", "ai_busy")
    assert chat.ended.is_set()


async def test_a_document_deleted_during_the_answer_is_no_source(
    app, planner_client, event, contract
):
    async def delete_document():
        async with app.state.test_sessions() as session:
            await session.execute(delete(Document).where(Document.id == uuid.UUID(contract)))
            await session.commit()

    class Deleting(FakeChat):
        async def stream(self, messages, tools):
            if self.prompts:
                await delete_document()
            async for piece in super().stream(messages, tools):
                yield piece

    use_chat(app, Deleting(calls(SEARCH), "Half [1]"))
    run = (await ask(planner_client, event.id))[-1][1]["run"]
    assert (run["status"], run["answer"], run["sources"]) == ("done", "Half", [])


async def test_tracing_is_off_whatever_the_environment_says(
    app, planner_client, event, monkeypatch
):
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    utils.get_env_var.cache_clear()
    seen = []

    class Looking(FakeChat):
        async def stream(self, messages, tools):
            seen.append(utils.tracing_is_enabled())
            async for piece in super().stream(messages, tools):
                yield piece

    use_chat(app, Looking("Yes"))
    try:
        assert utils.tracing_is_enabled()
        await ask(planner_client, event.id)
    finally:
        monkeypatch.undo()
        utils.get_env_var.cache_clear()
    assert seen == [False]


async def test_nothing_private_is_logged(app, planner_client, event, contract, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    use_chat(app, FakeChat(calls(SEARCH), ["Secretanswer [1]", RuntimeError("Secreterror")]))
    await ask(planner_client, event.id, "Secretquestion deposit")
    logs = caplog.text + "".join(capfd.readouterr())
    for private in ("Secret", CONTRACT, "propose_task(", "Copy amounts"):
        assert private not in logs
