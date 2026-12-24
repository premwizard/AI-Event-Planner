"""Uploads and vendor quotes for the integration tests."""

import uuid

from app.jobs.queue import READ_DOCUMENT
from app.services.document_processing import Tools, process_document
from app.services.passages import index_document
from tests.ai.fake_model import QUOTE_TEXT


async def upload(client, event_id, data=QUOTE_TEXT, name="quote.txt", **form):
    data = data.encode() if isinstance(data, str) else data
    return await client.post(
        f"/events/{event_id}/documents", files={"file": (name, data)}, data=form
    )


async def read_with(app, model, document_id, last_try=False) -> None:
    """Does what the worker does, inside the test's own transaction."""
    tools = Tools(app.state.test_sessions, app.state.storage, model)
    await process_document(tools, uuid.UUID(document_id), last_try)


async def add_contract(app, client, event_id, text, embedder=None, name="contract.txt") -> str:
    """A document whose text is read and ready to be searched. Returns its id."""
    r = await upload(client, event_id, text, name, kind="contract")
    assert r.status_code == 202, r.text
    await read_with(app, None, r.json()["id"])
    await index_document(app.state.test_sessions, embedder, uuid.UUID(r.json()["id"]))
    return r.json()["id"]


def line(amount="1000", category="catering", service="food", **more) -> dict:
    body = {"description": "Dinner", "category": category, "service": service, "amount": amount}
    return body | more


def quote_data(*items, **changes) -> dict:
    """A quote that can be confirmed. The total follows from the lines unless it is given."""
    items = list(items) or [line()]
    total = str(sum(int(item["amount"] or 0) for item in items))
    body = {"vendor_name": "Saffron Table", "total": total, "tax_included": "yes", "items": items}
    return body | {"confirm": True} | changes


async def add_quote(client, event_id, *items, selected=False, **changes) -> dict:
    r = await client.post(f"/events/{event_id}/vendor-quotes", json=quote_data(*items, **changes))
    assert r.status_code == 201, r.text
    if selected:
        r = await client.put(f"/vendor-quotes/{r.json()['id']}/selected", json={"selected": True})
        assert r.status_code == 200, r.text
    return r.json()


def reading_jobs(rows) -> list:
    return [row for row in rows if row.task_name == READ_DOCUMENT]
