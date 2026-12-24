"""The real queue and worker, on rows that are really committed."""

import asyncio
import signal
import subprocess
import sys
import uuid

import pytest
from langchain_core.exceptions import ModelRateLimitError
from sqlalchemy import text

from app.jobs.queue import connector_for, queue
from app.jobs.worker import recover_jobs, run_worker
from tests.ai.fake_model import FakeModel
from tests.factories import create_event
from tests.quote_helpers import upload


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
        query += "WHERE args->>'document_id' = :id"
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
        query += "WHERE args->>'document_id' = :id"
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


async def test_one_command_starts_it_and_a_request_to_stop_ends_it(settings, monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", settings.database_url)
    monkeypatch.setenv("CORS_ORIGINS", "http://allowed.test")
    monkeypatch.setenv("STORAGE_FOLDER", str(tmp_path))
    monkeypatch.setenv("AI_API_KEY", "")
    windows = sys.platform == "win32"
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if windows else 0
    process = subprocess.Popen(  # noqa: ASYNC220
        [sys.executable, "-m", "app.jobs.worker"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        creationflags=flags,
    )
    try:
        assert b"worker_started" in await asyncio.to_thread(process.stdout.readline)
        await asyncio.sleep(3)
        assert process.poll() is None
        process.send_signal(signal.CTRL_BREAK_EVENT if windows else signal.SIGTERM)
        output, _ = await asyncio.to_thread(process.communicate, timeout=20)
    finally:
        process.kill()
        process.stdout.close()
    assert (process.returncode, b"worker_stopped" in output) == (0, True), output
