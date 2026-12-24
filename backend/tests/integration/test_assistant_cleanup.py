import asyncio
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import text

from app.jobs.worker import run_worker
from app.models import AssistantProposal, AssistantRun, Event
from app.models.base import utc_now
from app.models.enums import ProposalKind, ProposalStatus, RunStatus
from app.services.assistant_cleanup import clean_up
from tests.factories import create_event

TIMEOUT = 120


@pytest.fixture
async def add(app, event):
    """Adds a run with a saved graph, and with one suggestion if its status is given."""

    async def make(status, age=timedelta(), proposal=None, expires=timedelta(days=1)) -> uuid.UUID:
        async with app.state.test_sessions() as session:
            own = await session.get(Event, uuid.UUID(event.id))
            ids = {"workspace_id": own.workspace_id, "event_id": own.id}
            run = AssistantRun(
                **ids,
                request_id=uuid.uuid4(),
                question="Who?",
                status=status,
                created_at=utc_now() - age,
            )
            session.add(run)
            await session.flush()
            if proposal:
                session.add(
                    AssistantProposal(
                        **ids,
                        run_id=run.id,
                        kind=ProposalKind.ADD_TASK,
                        content={"title": "Call", "due_date": None},
                        content_hash="0" * 64,
                        status=proposal,
                        expires_at=utc_now() + expires,
                    )
                )
            await add_graph(session, run.id)
            await session.commit()
            return run.id

    return make


async def add_graph(session, thread_id) -> None:
    values = {"id": str(thread_id)}
    for query in (
        "checkpoints (thread_id, checkpoint_id, checkpoint) VALUES (:id, '1', '{}')",
        "checkpoint_blobs (thread_id, channel, version, type) VALUES (:id, 'a', '1', 'empty')",
        "checkpoint_writes (thread_id, checkpoint_id, task_id, idx, channel, blob) "
        "VALUES (:id, '1', '1', 0, 'a', '')",
    ):
        await session.execute(text(f"INSERT INTO assistant.{query}"), values)


async def saved_graphs(app) -> list[set[str]]:
    async with app.state.test_sessions() as session:
        return [
            set(await session.scalars(text(f"SELECT thread_id FROM assistant.{table}")))
            for table in ("checkpoints", "checkpoint_blobs", "checkpoint_writes")
        ]


async def statuses_of(sessions) -> dict:
    async with sessions() as session:
        rows = await session.execute(text("SELECT id, status, failure FROM assistant_runs"))
        return {row.id: (row.status, row.failure) for row in rows}


async def test_only_what_is_over_is_ended_and_forgotten(app, add):
    running = await add(RunStatus.RUNNING)
    # At its limit, but perhaps still being saved.
    saving = await add(RunStatus.RUNNING, timedelta(seconds=TIMEOUT + 5))
    lost = await add(RunStatus.RUNNING, timedelta(seconds=TIMEOUT + 61))
    waiting = await add(RunStatus.WAITING, proposal=ProposalStatus.PENDING)
    decided = await add(RunStatus.WAITING, proposal=ProposalStatus.APPROVED)
    expired = await add(
        RunStatus.WAITING, proposal=ProposalStatus.PENDING, expires=timedelta(days=-1)
    )
    done = await add(RunStatus.DONE)
    async with app.state.test_sessions() as session:
        # Left by a run that was deleted with its event.
        await add_graph(session, uuid.uuid4())
        await session.commit()

    for _ in range(2):
        await clean_up(app.state.test_sessions, TIMEOUT)
        assert await statuses_of(app.state.test_sessions) == {
            running: ("running", None),
            saving: ("running", None),
            lost: ("failed", "stopped"),
            waiting: ("waiting", None),
            decided: ("done", None),
            expired: ("done", None),
            done: ("done", None),
        }
        assert await saved_graphs(app) == [{str(running), str(saving), str(waiting)}] * 3


async def test_the_worker_cleans_up(real_planner, app, settings):
    event_id = uuid.UUID((await create_event(real_planner))["id"])
    async with app.state.sessions() as session:
        event = await session.get(Event, event_id)
        run = AssistantRun(
            workspace_id=event.workspace_id,
            event_id=event.id,
            request_id=uuid.uuid4(),
            question="Who?",
            created_at=utc_now() - timedelta(hours=1),
        )
        session.add(run)
        await session.commit()
    working = asyncio.create_task(run_worker(settings, None))
    try:
        async with asyncio.timeout(5):
            ended = ("failed", "stopped")
            while (await statuses_of(app.state.sessions))[run.id] != ended:  # noqa: ASYNC110
                await asyncio.sleep(0.02)
    finally:
        working.cancel()
        await asyncio.gather(working, return_exceptions=True)
