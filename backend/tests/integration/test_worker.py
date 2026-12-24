"""The real queue and worker, on rows that are really committed."""

import asyncio
import contextlib
import signal
import subprocess
import sys
import time
import uuid

import pytest
from langchain_core.exceptions import ModelRateLimitError
from sqlalchemy import text

from app.jobs.queue import connector_for, queue
from app.jobs.worker import recover_jobs, run_worker
from tests.ai.fake_model import FakeModel
from tests.factories import create_event
from tests.quote_helpers import upload

WINDOWS = sys.platform == "win32"
# Windows cannot send Ctrl+C to one process, only Ctrl+Break.
REQUESTS_TO_STOP = [signal.CTRL_BREAK_EVENT] if WINDOWS else [signal.SIGTERM, signal.SIGINT]


@pytest.fixture
async def document(real_planner, app):
    event = await create_event(real_planner)
    created = (await upload(real_planner, event["id"])).json()
    yield created
    async with app.state.sessions() as session:
        # Jobs have no link to the planner, who is deleted after this.
        await session.execute(text("DELETE FROM procrastinate_jobs"))
        await session.commit()


async def look(client, document) -> dict:
    return (await client.get(f"/documents/{document['id']}")).json()


async def job_of(app, document):
    async with app.state.sessions() as session:
        query = "SELECT status, attempts, worker_id FROM procrastinate_jobs "
        # Not the job that prepares the document for search, which follows it.
        query += "WHERE args->>'document_id' = :id AND task_name = 'read_document'"
        return (await session.execute(text(query), {"id": document["id"]})).one_or_none()


async def test_the_worker_reads_what_was_uploaded(real_planner, app, document, settings):
    await run_worker(settings, FakeModel(), wait=False)
    after = await look(real_planner, document)
    assert (after["status"], after["quote_id"] is None) == ("ready", False)
    assert await job_of(app, document) is None


async def test_a_busy_service_leaves_the_job_for_later(real_planner, app, document, settings):
    await run_worker(settings, FakeModel(ModelRateLimitError("429")), wait=False)
    assert (await look(real_planner, document))["status"] == "queued"
    job = await job_of(app, document)
    assert (job.status, job.attempts) == ("todo", 1)


async def test_a_killed_workers_job_is_done_by_the_next_one(real_planner, app, document, settings):
    # What a worker leaves behind when it is killed in the middle of the job.
    async with app.state.sessions() as session:
        gone = await session.scalar(
            text(
                "INSERT INTO procrastinate_workers (last_heartbeat) "
                "VALUES (now() - interval '5 minutes') RETURNING id"
            )
        )
        query = "UPDATE procrastinate_jobs SET status = 'doing', worker_id = :worker "
        # Not the job that prepares the document for search, which follows it.
        query += "WHERE args->>'document_id' = :id AND task_name = 'read_document'"
        await session.execute(text(query), {"worker": gone, "id": document["id"]})
        query = "UPDATE documents SET status = 'reading' WHERE id = :id"
        await session.execute(text(query), {"id": uuid.UUID(document["id"])})
        await session.commit()

    with queue.replace_connector(connector_for(settings.database_url)) as jobs:
        async with jobs.open_async():
            await recover_jobs(jobs)
            await recover_jobs(jobs)
    model = FakeModel()
    await run_worker(settings, model, wait=False)
    assert (await look(real_planner, document))["status"] == "ready"
    assert len(model.prompts) == 1


@pytest.fixture
def start_worker(settings, monkeypatch):
    """Starts the real command in its own process, and leaves nothing behind."""
    monkeypatch.setenv("DATABASE_URL", settings.database_url)
    monkeypatch.setenv("CORS_ORIGINS", "http://allowed.test")
    monkeypatch.setenv("STORAGE_FOLDER", str(settings.storage_folder))
    monkeypatch.setenv("AI_API_KEY", "")
    # Otherwise it could come from .env, and the worker would download the model.
    monkeypatch.setenv("EMBEDDING_MODEL", "")

    @contextlib.contextmanager
    def start(module="app.jobs.worker"):
        # A script that starts it with "&" leaves Ctrl+C ignored, which a new process inherits.
        before = signal.signal(signal.SIGINT, signal.SIG_IGN)
        try:
            process = subprocess.Popen(
                [sys.executable, "-m", module],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if WINDOWS else 0,
            )
        finally:
            signal.signal(signal.SIGINT, before)
        # Leaving this closes the pipe and waits, also after a failure.
        with process:
            try:
                yield process
            finally:
                process.kill()

    return start


async def wait_for_line(process, words: bytes) -> None:
    lines = []
    while line := await asyncio.to_thread(process.stdout.readline):
        lines.append(line)
        if words in line:
            return
    pytest.fail(f"The worker ended early: {lines}")


async def assert_it_ends_well(process) -> bytes:
    output, _ = await asyncio.to_thread(process.communicate, timeout=20)
    assert (process.returncode, b"worker_stopped" in output) == (0, True), output
    return output


@pytest.mark.parametrize("request_to_stop", REQUESTS_TO_STOP)
async def test_an_idle_worker_stops_at_once(start_worker, request_to_stop):
    with start_worker() as process:
        await wait_for_line(process, b"worker_started")
        await asyncio.sleep(3)
        assert process.poll() is None
        asked = time.monotonic()
        process.send_signal(request_to_stop)
        await assert_it_ends_well(process)
        assert time.monotonic() - asked < 10


@pytest.mark.parametrize("delay", [0, 0.1, 0.3])
async def test_a_worker_can_be_stopped_while_it_starts(start_worker, delay):
    with start_worker() as process:
        await wait_for_line(process, b"worker_started")
        await asyncio.sleep(delay)
        process.send_signal(REQUESTS_TO_STOP[0])
        await assert_it_ends_well(process)


@pytest.mark.parametrize("request_to_stop", REQUESTS_TO_STOP)
@pytest.mark.parametrize("times", [1, 2])
async def test_a_running_job_is_finished_before_the_worker_stops(
    real_planner, app, document, start_worker, monkeypatch, request_to_stop, times
):
    monkeypatch.setenv("SAMPLE_READER_SECONDS", "4")
    with start_worker("tests.ai.sample_worker") as process:
        async with asyncio.timeout(20):
            while (await look(real_planner, document))["status"] != "reading":  # noqa: ASYNC110
                await asyncio.sleep(0.1)
        for _ in range(times):
            process.send_signal(request_to_stop)
            await asyncio.sleep(0.5)
        # Otherwise the job was already done and this shows nothing.
        assert (await look(real_planner, document))["status"] == "reading"
        output = await assert_it_ends_well(process)
    assert (await look(real_planner, document))["status"] == "ready", output
    assert await job_of(app, document) is None
