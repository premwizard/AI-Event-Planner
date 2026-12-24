"""Answers over a real server and real connections: who holds what, and what every end frees."""

import asyncio
import uuid
from contextlib import asynccontextmanager
from dataclasses import replace

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text

from app.ai.assistant_answer import finish_waiting_run
from app.core import answer_stream
from app.core.answer_stream import RunningAnswers, StreamEvent
from app.main import create_app
from app.models import AssistantRun
from tests.ai.fake_chat import SUMMARY, TASK, FakeChat, Hang, calls
from tests.assistant_helpers import ask, look, question, read_events, send, use_chat
from tests.conftest import delete_user, log_in
from tests.factories import create_event
from tests.integration.test_slow_clients import eventually, serve
from tests.locks import wait_for_waiters
from tests.proposal_helpers import approve, refusal


@pytest.fixture
async def tiny(settings):
    """An app with one database connection and one place for an answer."""
    limits = {"db_pool_size": 1, "db_max_overflow": 0, "db_pool_timeout_seconds": 0.5}
    return create_app(settings.model_copy(update=limits | {"answers_at_once": 1}))


@asynccontextmanager
async def planner_at(app):
    """A signed-in planner with two events, whose requests go through a real server."""
    user_id = uuid.uuid4()
    login = await log_in(app.state.sessions, user_id)
    try:
        async with serve(app) as port:
            url = f"http://127.0.0.1:{port}"
            async with AsyncClient(base_url=url, headers=login, trust_env=False) as client:
                body = {"business_name": "Stream", "currency": "INR"}
                (await client.post("/workspaces", json=body)).raise_for_status()
                events = [(await create_event(client))["id"] for _ in range(2)]
                yield client, *events
    finally:
        async with app.state.sessions() as session:
            await delete_user(session, user_id)
        await app.state.engine.dispose()


def give(app, *answers) -> FakeChat:
    """Keeps the real checkpointer, which the server opened when it started."""
    chat = FakeChat(*answers)
    app.state.assistant = replace(app.state.assistant, model=chat)
    return chat


@asynccontextmanager
async def open_question(client, event_id):
    async with client.stream(
        "POST", f"/events/{event_id}/assistant/questions", json=question()
    ) as response:
        assert response.status_code == 200
        yield response.aiter_text()


async def stored(app) -> list[tuple[str, str | None]]:
    async with app.state.sessions() as session:
        rows = await session.execute(select(AssistantRun.status, AssistantRun.failure))
        return [(row.status.value, row.failure) for row in rows]


async def test_nothing_is_held_while_the_model_works(tiny):
    async with planner_at(tiny) as (client, first, second):
        chat = give(tiny, calls(SUMMARY), ["Half", Hang])
        async with open_question(client, first) as pieces:
            assert "started" in await anext(pieces)
            await asyncio.wait_for(chat.hanging.wait(), 5)
            # Listed right away, although the only connection could have been taken.
            [run] = (await look(client, first))["runs"]
            assert run["status"] == "running"
            # The one place is taken, for this process as a whole.
            assert refusal(await send(client, second)) == (503, "ai_busy")
            assert (await look(client, second))["runs"] == []


async def test_a_closed_tab_ends_everything(tiny):
    async with planner_at(tiny) as (client, first, second):
        chat = give(tiny, ["Half", Hang])
        async with open_question(client, first) as pieces:
            await anext(pieces)
            await asyncio.wait_for(chat.hanging.wait(), 5)
            assert not chat.ended.is_set()
        # Noticed at once, not when the next piece is sent.
        await asyncio.wait_for(chat.ended.wait(), 2)
        async with asyncio.timeout(5):
            while await stored(tiny) != [("failed", "stopped")]:  # noqa: ASYNC110
                await asyncio.sleep(0.02)
        await eventually(lambda: tiny.state.answers._free == 1)
        give(tiny, "Yes")
        for event_id in (first, second):
            assert (await ask(client, event_id))[-1][0] == "done"


async def test_a_stopping_server_saves_the_run(tiny):
    user_id = uuid.uuid4()
    login = await log_in(tiny.state.sessions, user_id)
    try:
        async with AsyncClient(headers=login, trust_env=False) as client:
            async with serve(tiny) as port:
                client.base_url = f"http://127.0.0.1:{port}"
                body = {"business_name": "Stop", "currency": "INR"}
                (await client.post("/workspaces", json=body)).raise_for_status()
                event_id = (await create_event(client))["id"]
                chat = give(tiny, [Hang])
                asked = asyncio.create_task(send(client, event_id))
                await asyncio.wait_for(chat.hanging.wait(), 5)
            # The server is gone, after the two seconds it gives to open replies.
            assert chat.ended.is_set()
            assert await stored(tiny) == [("failed", "stopped")]
            await asyncio.gather(asked, return_exceptions=True)
    finally:
        async with tiny.state.sessions() as session:
            await delete_user(session, user_id)
        await tiny.state.engine.dispose()


async def test_a_second_request_to_stop_does_not_break_off_the_saving():
    saved = []

    async def answer():
        try:
            yield StreamEvent("started", {})
            await asyncio.Event().wait()
        finally:
            await asyncio.sleep(0.05)
            saved.append(True)

    answers = RunningAnswers(1)
    answers.take_place()
    reply = answers.start(answer())
    await asyncio.sleep(0)
    await asyncio.gather(answers.stop(), answers.stop())
    assert saved == [True] and reply.work.cancelled()
    answers.take_place()


async def test_a_waiting_run_is_resumed_after_a_restart(tiny, settings, monkeypatch):
    async with planner_at(tiny) as (client, first, _):
        chat = give(tiny, calls(TASK, text="I can add this."))
        run = (await ask(client, first))[-1][1]["run"]
        assert run["status"] == "waiting"
        saved = text("SELECT count(*) FROM assistant.checkpoints WHERE thread_id = :id")
        async with tiny.state.sessions() as session:
            assert await session.scalar(saved, {"id": run["id"]}) >= 1

        # Another process, which has only the database in common.
        other = create_app(settings)
        finished = []

        async def finish(parts, run_id):
            await finish_waiting_run(parts, run_id)
            finished.append(str(run_id))

        monkeypatch.setattr("app.ai.assistant_answer.finish_waiting_run", finish)
        async with serve(other) as port:
            url = f"http://127.0.0.1:{port}"
            async with AsyncClient(base_url=url, headers=client.headers, trust_env=False) as again:
                assert (await approve(again, run["proposals"][0])).status_code == 200
                assert (await look(again, first))["runs"][0]["status"] == "done"
        assert finished == [run["id"]]
        assert await stored(tiny) == [("done", None)]
        assert len(chat.prompts) == 1


async def test_a_quiet_model_does_not_lose_the_connection(app, planner_client, event, monkeypatch):
    monkeypatch.setattr(answer_stream, "KEEP_OPEN_SECONDS", 0.02)

    class Slow(FakeChat):
        async def stream(self, messages, tools):
            await asyncio.sleep(0.1)
            yield (await anext(super().stream(messages, tools)))

    use_chat(app, Slow("Yes"))
    r = await send(planner_client, event.id)
    assert r.text.count(": still working\n\n") >= 2
    assert read_events(r.text)[-1][0] == "done"


async def test_two_questions_at_the_same_moment(real_planner, app):
    """Counted in the database, so that it also holds for two API processes."""
    use_chat(app, FakeChat(["Half", Hang]), timeout_seconds=1)
    event_id = (await create_event(real_planner))["id"]
    async with app.state.sessions() as holder:
        await holder.execute(text("SELECT id FROM workspaces FOR NO KEY UPDATE"))
        asked = [asyncio.create_task(send(real_planner, event_id)) for _ in range(2)]
        await wait_for_waiters(app, 2)
        await holder.commit()
    replies = await asyncio.gather(*asked)
    assert sorted(reply.status_code for reply in replies) == [200, 409]
