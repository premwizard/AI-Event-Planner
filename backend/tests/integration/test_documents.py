import uuid
from datetime import timedelta

import pytest
from sqlalchemy import text

from app.services import documents
from tests.ai.fake_model import FakeModel
from tests.factories import completion_data, create_event
from tests.quote_helpers import read_with, reading_jobs, upload
from tests.unit.pdf_helpers import make_pdf


async def jobs(session):
    rows = await session.execute(text("SELECT task_name, args, lock FROM procrastinate_jobs"))
    return rows.all()


async def test_an_upload_is_stored_and_queued(planner_client, event, session, app):
    r = await upload(planner_client, event.id)
    body = r.json()
    assert r.status_code == 202
    assert (body["status"], body["failure"], body["quote_id"]) == ("queued", None, None)
    assert (body["filename"], body["kind"]) == ("quote.txt", "quote")
    [job] = reading_jobs(await jobs(session))
    assert (job.args, job.lock) == ({"document_id": body["id"]}, f"document:{body['id']}")
    listed = (await planner_client.get(f"/events/{event.id}/documents")).json()
    assert listed == {"items": [body], "next_cursor": None}


async def test_the_type_comes_from_the_content(planner_client, event):
    r = await upload(planner_client, event.id, make_pdf([(50, 700, "Quote")]), name="holiday.txt")
    assert r.json()["content_type"] == "application/pdf"


@pytest.mark.parametrize(
    "data,code",
    [(b"", "empty"), (b"PK\x03\x04\x00\x00\x00\x01\x02", "unsupported_type")],
)
async def test_other_files_are_refused(planner_client, event, session, data, code):
    r = await upload(planner_client, event.id, data)
    assert (r.status_code, r.json()["error"]["code"]) == (422, code)
    assert await jobs(session) == []


async def test_eleven_megabytes_are_refused(planner_client, event):
    r = await upload(planner_client, event.id, b"a" * (11 * 1024 * 1024))
    assert (r.status_code, r.json()["error"]["code"]) == (413, "request_too_large")


async def test_the_same_file_twice_gives_one_document(planner_client, event, session, app):
    first = (await upload(planner_client, event.id)).json()
    await read_with(app, FakeModel(), first["id"])
    again = (await upload(planner_client, event.id, name="copy.txt")).json()
    assert again["id"] == first["id"]
    assert again["quote_id"] is not None
    assert len(reading_jobs(await jobs(session))) == 1


async def test_uploads_are_limited_per_hour(planner_client, event, app, monkeypatch):
    app.state.settings = app.state.settings.model_copy(update={"uploads_per_hour": 2})
    for number in range(2):
        assert (await upload(planner_client, event.id, f"Quote {number}")).status_code == 202
    r = await upload(planner_client, event.id, "Quote 3")
    assert (r.status_code, r.json()["error"]["code"]) == (429, "hourly_limit")
    now = documents.count_use.__globals__["utc_now"]
    monkeypatch.setattr("app.core.rate_limit.utc_now", lambda: now() + timedelta(hours=1))
    assert (await upload(planner_client, event.id, "Quote 3")).status_code == 202


async def test_refused_files_count_towards_the_limit(planner_client, event, app):
    app.state.settings = app.state.settings.model_copy(update={"uploads_per_hour": 2})
    for _ in range(2):
        assert (await upload(planner_client, event.id, bytes(100))).status_code == 422
    assert (await upload(planner_client, event.id)).status_code == 429


async def test_text_far_above_the_limit_is_refused_at_once(planner_client, event, session):
    r = await upload(planner_client, event.id, b"a quote " * 200_000)
    assert (r.status_code, r.json()["error"]["code"]) == (422, "too_much_text")
    assert await jobs(session) == []


async def test_a_file_in_an_older_encoding_says_to_paste_it(planner_client, event):
    r = await upload(planner_client, event.id, "Café £450".encode("cp1252"))
    assert (r.status_code, r.json()["error"]["code"]) == (422, "old_encoding")


async def test_a_closed_event_takes_no_documents(planner_client, event):
    r = await planner_client.post(f"/events/{event.id}/complete", json=completion_data())
    assert r.status_code == 200
    r = await upload(planner_client, event.id)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "event_closed")


async def test_the_file_comes_back_as_a_download(planner_client, event):
    data = make_pdf([(50, 700, "Quote")])
    created = (await upload(planner_client, event.id, data, name="Menü.pdf")).json()
    r = await planner_client.get(f"/documents/{created['id']}/file")
    assert r.content == data
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["content-disposition"] == "attachment; filename*=UTF-8''Men%C3%BC.pdf"
    assert r.headers["x-content-type-options"] == "nosniff"


async def test_a_lost_file_is_explained(planner_client, event, app, session):
    created = (await upload(planner_client, event.id)).json()
    key = await session.scalar(text("SELECT storage_key FROM documents"))
    await app.state.storage.delete(key)
    r = await planner_client.get(f"/documents/{created['id']}/file")
    assert (r.status_code, r.json()["error"]["code"]) == (404, "file_missing")
    await read_with(app, FakeModel(), created["id"])
    after = (await planner_client.get(f"/documents/{created['id']}")).json()
    assert (after["status"], after["failure"]["code"]) == ("failed", "file_missing")


async def test_only_failed_documents_can_be_tried_again(planner_client, event, app, session):
    created = (await upload(planner_client, event.id)).json()
    path = f"/documents/{created['id']}/retry"
    r = await planner_client.post(path)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "document_not_failed")
    await read_with(app, None, created["id"])
    r = await planner_client.post(path)
    assert (r.status_code, r.json()["status"], r.json()["failure"]) == (202, "queued", None)
    assert len(reading_jobs(await jobs(session))) == 2


async def test_deleting_takes_the_draft_and_queues_the_file(planner_client, event, app, session):
    created = (await upload(planner_client, event.id)).json()
    await read_with(app, FakeModel(), created["id"])
    assert (await planner_client.delete(f"/documents/{created['id']}")).status_code == 204
    quotes = (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()
    assert quotes["items"] == []
    assert "delete_files" in [job.task_name for job in await jobs(session)]
    assert (await planner_client.get(f"/documents/{created['id']}")).status_code == 404


async def test_another_workspace_sees_nothing(planner_client, other_planner_client, event):
    created = (await upload(planner_client, event.id)).json()
    for method, path in [
        ("GET", ""),
        ("GET", "/pages"),
        ("GET", "/file"),
        ("POST", "/retry"),
        ("DELETE", ""),
    ]:
        r = await other_planner_client.request(method, f"/documents/{created['id']}{path}")
        assert (r.status_code, r.json()["error"]["code"]) == (404, "document_not_found")
    assert (await upload(other_planner_client, event.id)).status_code == 404
    assert (await other_planner_client.get(f"/events/{event.id}/documents")).status_code == 404


async def test_documents_are_paged(planner_client):
    event_id = (await create_event(planner_client))["id"]
    ids = [(await upload(planner_client, event_id, f"Quote {n}")).json()["id"] for n in range(3)]
    first = (await planner_client.get(f"/events/{event_id}/documents?limit=2")).json()
    cursor = first["next_cursor"]
    rest = (await planner_client.get(f"/events/{event_id}/documents?cursor={cursor}")).json()
    assert [d["id"] for d in first["items"] + rest["items"]] == ids[::-1]


async def test_an_unknown_document_is_404(planner_client):
    assert (await planner_client.get(f"/documents/{uuid.uuid4()}")).status_code == 404
