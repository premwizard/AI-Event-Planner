"""Which questions are refused, and how many may run at once."""

import uuid
from datetime import timedelta

import pytest
from langchain_core.exceptions import ModelRateLimitError
from sqlalchemy import delete, func, select

from app.ai import assistant_graph
from app.models import AssistantRun, Event
from app.models.base import utc_now
from app.models.usage import UsageCount
from tests.ai.fake_chat import FakeChat
from tests.assistant_helpers import ask, look, question, send, use_chat
from tests.factories import create_event
from tests.proposal_helpers import refusal

BUSY = ModelRateLimitError("429")


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(assistant_graph, "RETRY_AFTER_SECONDS", 0)


async def test_a_question_is_refused(app, planner_client, other_planner_client, event):
    assert refusal(await send(planner_client, event.id)) == (409, "ai_not_set_up")
    use_chat(app, FakeChat("Yes"))
    assert refusal(await send(planner_client, uuid.uuid4())) == (404, "event_not_found")
    assert refusal(await send(other_planner_client, event.id)) == (404, "event_not_found")
    assert (await other_planner_client.get(f"/events/{event.id}/assistant")).status_code == 404

    request_id = uuid.uuid4()
    await ask(planner_client, event.id, request_id=request_id)
    again = await send(planner_client, event.id, request_id=request_id)
    assert refusal(again) == (409, "question_repeated")

    app.state.settings = app.state.settings.model_copy(update={"questions_per_hour": 1})
    assert refusal(await send(planner_client, event.id)) == (429, "hourly_limit")
    closed = await planner_client.post(f"/events/{event.id}/stage", json={"stage": "cancelled"})
    assert closed.status_code == 200, closed.text
    assert refusal(await send(planner_client, event.id)) == (409, "event_closed")
    assert len((await look(planner_client, event.id))["runs"]) == 1


async def test_both_endpoints_need_a_login(client):
    path = f"/events/{uuid.uuid4()}/assistant"
    assert (await client.get(path)).status_code == 401
    assert (await client.post(f"{path}/questions", json=question())).status_code == 401


def test_the_api_describes_the_stream(app):
    described = app.openapi()["paths"]["/events/{event_id}/assistant/questions"]["post"]
    assert "text/event-stream" in described["responses"]["200"]["content"]


async def add_running(app, event_id, age=timedelta()) -> None:
    async with app.state.test_sessions() as session:
        event = await session.get(Event, uuid.UUID(event_id))
        session.add(
            AssistantRun(
                workspace_id=event.workspace_id,
                event_id=event.id,
                request_id=uuid.uuid4(),
                question="Running",
                created_at=utc_now() - age,
            )
        )
        await session.commit()


async def test_running_questions_are_limited(app, planner_client, event):
    use_chat(app, FakeChat("Yes"))
    second, third = [(await create_event(planner_client))["id"] for _ in range(2)]
    await add_running(app, event.id)
    assert refusal(await send(planner_client, event.id)) == (409, "question_running")
    assert (await ask(planner_client, second))[-1][0] == "done"
    await add_running(app, second)
    assert refusal(await send(planner_client, third)) == (409, "question_running")


async def test_a_run_that_lost_its_server_does_not_block(app, planner_client, event):
    use_chat(app, FakeChat("Yes"))
    # At its limit, but it may still be saving its end.
    await add_running(app, event.id, timedelta(seconds=179))
    assert (await look(planner_client, event.id))["runs"][0]["status"] == "running"
    assert refusal(await send(planner_client, event.id)) == (409, "question_running")
    async with app.state.test_sessions() as session:
        await session.execute(delete(AssistantRun))
        await session.commit()

    await add_running(app, event.id, timedelta(seconds=181))
    [lost] = (await look(planner_client, event.id))["runs"]
    assert (lost["status"], lost["failure"]["code"]) == ("failed", "stopped")
    assert (await ask(planner_client, event.id))[-1][0] == "done"
    assert len((await look(planner_client, event.id))["runs"]) == 1


async def test_a_question_without_a_place_is_not_counted(app, planner_client, event):
    chat = FakeChat("Yes")
    use_chat(app, chat)
    for _ in range(app.state.settings.answers_at_once):
        app.state.answers.take_place()
    assert refusal(await send(planner_client, event.id)) == (503, "ai_busy")
    async with app.state.test_sessions() as session:
        counted = select(func.count(UsageCount.id)).where(UsageCount.action == "question")
        assert await session.scalar(counted) == 0
    assert (await look(planner_client, event.id))["runs"] == []
    app.state.answers.give_back()
    # Each finished answer frees its place for the next.
    for _ in range(2):
        assert (await ask(planner_client, event.id))[-1][0] == "done"
    chat.answers = [[BUSY]]
    for _ in range(2):
        assert (await ask(planner_client, event.id))[-1][0] == "failed"


async def test_only_the_latest_thirty_are_shown(app, planner_client, event):
    for minutes in range(32):
        await add_running(app, event.id, timedelta(minutes=minutes + 5))
    runs = (await look(planner_client, event.id))["runs"]
    times = [run["created_at"] for run in runs]
    assert len(runs) == 30 and times == sorted(times)
