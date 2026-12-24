"""Uploads that go wrong or come at the same moment: nothing is lost, and nothing is left behind."""

import asyncio
import threading
import uuid

import pytest
from sqlalchemy import text

from app.jobs.worker import run_worker
from app.services import documents
from app.services.storage import FolderStorage
from tests.ai.fake_model import FakeModel
from tests.factories import completion_data, create_event
from tests.quote_helpers import read_with, reading_jobs, upload


@pytest.fixture
def files(app, tmp_path):
    """The stored files of this test alone."""
    app.state.storage = FolderStorage(tmp_path)
    return lambda: [path for path in tmp_path.rglob("*") if path.is_file()]


@pytest.fixture
async def no_jobs_left(app):
    """Jobs have no link to the planner, so real_planner does not delete them."""
    yield
    async with app.state.sessions() as session:
        await session.execute(text("DELETE FROM procrastinate_jobs"))
        await session.commit()


async def jobs(session):
    return (await session.execute(text("SELECT task_name, args FROM procrastinate_jobs"))).all()


async def key_of(session, document) -> str:
    query = text("SELECT storage_key FROM documents WHERE id = :id")
    return await session.scalar(query, {"id": uuid.UUID(document["id"])})


async def listed(client, event_id) -> list[dict]:
    return (await client.get(f"/events/{event_id}/documents")).json()["items"]


async def test_without_its_job_there_is_no_document(planner_client, event, files, monkeypatch):
    async def fails(*_):
        raise RuntimeError("no job")

    monkeypatch.setattr(documents, "enqueue_reading", fails)
    assert (await upload(planner_client, event.id)).status_code == 500
    # Otherwise it would say "queued" for ever.
    assert await listed(planner_client, event.id) == []
    assert files() == []


async def test_a_duplicate_leaves_one_file(planner_client, event, files):
    for _ in range(2):
        assert (await upload(planner_client, event.id)).status_code == 202
    assert len(files()) == 1


async def test_uploads_at_the_same_moment_cannot_pass_the_limit(real_planner, app, no_jobs_left):
    app.state.settings = app.state.settings.model_copy(update={"uploads_per_hour": 3})
    event = await create_event(real_planner)
    replies = await asyncio.gather(
        *(upload(real_planner, event["id"], f"Quote {number}") for number in range(9))
    )
    assert sorted(r.status_code for r in replies) == [202] * 3 + [429] * 6
    assert len(await listed(real_planner, event["id"])) == 3


async def test_the_content_is_checked_without_holding_anything_up(
    real_planner, app, no_jobs_left, monkeypatch
):
    seen = []
    check = documents.check_upload

    def watched(*args):
        in_use = app.state.engine.pool.checkedout()
        seen.append((threading.current_thread() is threading.main_thread(), in_use))
        return check(*args)

    monkeypatch.setattr(documents, "check_upload", watched)
    event = await create_event(real_planner)
    assert (await upload(real_planner, event["id"])).status_code == 202
    # Neither the event loop nor a database connection.
    assert seen == [(False, 0)]


async def test_uploading_again_replaces_a_missing_file(planner_client, event, app, session, files):
    created = (await upload(planner_client, event.id)).json()
    files()[0].unlink()
    await read_with(app, FakeModel(), created["id"])
    again = (await upload(planner_client, event.id)).json()
    assert (again["id"], again["status"], again["failure"]) == (created["id"], "queued", None)
    assert len(reading_jobs(await jobs(session))) == 2
    assert (await planner_client.get(f"/documents/{created['id']}/file")).status_code == 200
    await read_with(app, FakeModel(), created["id"])
    assert (await listed(planner_client, event.id))[0]["status"] == "ready"


async def test_two_uploads_after_a_failure_queue_it_once(real_planner, app, no_jobs_left, files):
    event = await create_event(real_planner)
    created = (await upload(real_planner, event["id"])).json()
    async with app.state.sessions() as session:
        await session.execute(text("DELETE FROM procrastinate_jobs"))
        query = "UPDATE documents SET status = 'failed', failure = 'damaged' WHERE id = :id"
        await session.execute(text(query), {"id": uuid.UUID(created["id"])})
        await session.commit()
    replies = await asyncio.gather(*(upload(real_planner, event["id"]) for _ in range(3)))
    assert {(r.status_code, r.json()["id"], r.json()["status"]) for r in replies} == {
        (202, created["id"], "queued")
    }
    async with app.state.sessions() as session:
        names = [job.task_name for job in await jobs(session)]
        kept = await key_of(session, created)
    # The old file goes once the new one has taken its place.
    assert sorted(names) == ["delete_files", "read_document"]
    assert any(str(path).endswith(kept) for path in files())
    assert len(files()) == 2


async def test_a_deleted_documents_file_is_really_deleted(
    real_planner, settings, app, no_jobs_left
):
    event = await create_event(real_planner)
    created = (await upload(real_planner, event["id"])).json()
    async with app.state.sessions() as session:
        key = await key_of(session, created)
    assert (settings.storage_folder / key).is_file()
    assert (await real_planner.delete(f"/documents/{created['id']}")).status_code == 204
    await run_worker(settings, FakeModel(), wait=False)
    assert not (settings.storage_folder / key).exists()


async def test_the_files_of_a_deleted_past_event_are_queued_for_deletion(
    planner_client, event, session
):
    key = await key_of(session, (await upload(planner_client, event.id)).json())
    r = await planner_client.post(f"/events/{event.id}/complete", json=completion_data())
    assert r.status_code == 200
    assert (await planner_client.delete(f"/past-events/{event.id}")).status_code == 204
    assert ("delete_files", {"storage_keys": [key]}) in [tuple(j) for j in await jobs(session)]
