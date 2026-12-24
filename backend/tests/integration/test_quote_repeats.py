"""The same quote sent twice, and the same quote open in two tabs."""

import asyncio
import uuid
from functools import partial

import pytest

from tests.factories import completion_data, create_event
from tests.locks import race
from tests.quote_helpers import add_quote, line, quote_data, upload


async def count(client, event_id) -> int:
    return len((await client.get(f"/events/{event_id}/vendor-quotes")).json()["items"])


async def test_the_same_request_again_returns_the_saved_quote(planner_client, event):
    path, body = f"/events/{event.id}/vendor-quotes", quote_data(request_id=str(uuid.uuid4()))
    first = (await planner_client.post(path, json=body)).json()
    again = await planner_client.post(path, json=body | {"notes": "Sent again"})
    assert (again.status_code, again.json()) == (201, first)
    assert await count(planner_client, event.id) == 1
    other = await planner_client.post(path, json=body | {"request_id": str(uuid.uuid4())})
    assert other.json()["id"] != first["id"]
    # Without an id every request is a new quote, as before.
    assert (await add_quote(planner_client, event.id))["id"] not in (
        first["id"],
        other.json()["id"],
    )


async def test_a_repeat_beside_a_document_is_not_refused(planner_client, event):
    document = (await upload(planner_client, event.id)).json()
    body = quote_data(document_id=document["id"], request_id=str(uuid.uuid4()))
    path = f"/events/{event.id}/vendor-quotes"
    first = (await planner_client.post(path, json=body)).json()
    assert (await planner_client.post(path, json=body)).json() == first
    r = await planner_client.post(path, json=body | {"request_id": str(uuid.uuid4())})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "document_has_quote")
    assert r.json()["error"]["details"] == [{"quote_id": first["id"]}]


async def test_a_repeat_after_the_event_closed_still_answers(planner_client, event):
    path, body = f"/events/{event.id}/vendor-quotes", quote_data(request_id=str(uuid.uuid4()))
    first = (await planner_client.post(path, json=body)).json()
    r = await planner_client.post(f"/events/{event.id}/complete", json=completion_data())
    assert r.status_code == 200
    again = await planner_client.post(path, json=body)
    assert (again.status_code, again.json()) == (201, first)


async def test_another_workspaces_request_id_reveals_nothing(
    planner_client, other_planner_client, event
):
    body = quote_data(request_id=str(uuid.uuid4()))
    mine = (await planner_client.post(f"/events/{event.id}/vendor-quotes", json=body)).json()
    r = await other_planner_client.post(f"/events/{event.id}/vendor-quotes", json=body)
    assert r.status_code == 404
    theirs = await create_event(other_planner_client)
    body["vendor_name"] = "Theirs"
    r = await other_planner_client.post(f"/events/{theirs['id']}/vendor-quotes", json=body)
    assert (r.status_code, r.json()["vendor_name"]) == (201, "Theirs")
    assert r.json()["id"] != mine["id"]


async def test_two_requests_together_save_one_quote(app, real_planner):
    event_id = (await create_event(real_planner))["id"]
    body = quote_data(request_id=str(uuid.uuid4()))
    send = partial(real_planner.post, f"/events/{event_id}/vendor-quotes", json=body)
    first, second = await race(app, event_id, send, send)
    assert (first.status_code, second.status_code) == (201, 201)
    assert first.json() == second.json()
    assert await count(real_planner, event_id) == 1


async def test_one_id_used_for_two_events_at_once_saves_one_quote(real_planner):
    """Nothing makes these wait for each other, so the database has to decide."""
    events = [(await create_event(real_planner))["id"] for _ in range(2)]
    for _ in range(5):
        body = quote_data(request_id=str(uuid.uuid4()))
        sent = [real_planner.post(f"/events/{e}/vendor-quotes", json=body) for e in events]
        first, second = await asyncio.gather(*sent)
        assert (first.status_code, second.status_code) == (201, 201)
        assert first.json() == second.json()
    assert sum([await count(real_planner, e) for e in events]) == 5


async def test_an_outdated_change_is_refused(planner_client, event):
    quote = await add_quote(planner_client, event.id)
    path = f"/vendor-quotes/{quote['id']}"
    changed = await planner_client.put(path, json=quote_data(line("5"), version=quote["version"]))
    assert (changed.status_code, changed.json()["version"]) == (200, quote["version"] + 1)
    r = await planner_client.put(path, json=quote_data(line("6"), version=quote["version"]))
    assert (r.status_code, r.json()["error"]["code"]) == (409, "quote_changed")
    assert (await planner_client.get(path)).json() == changed.json()
    # Without a version the last one wins, as before.
    r = await planner_client.put(path, json=quote_data(line("7")))
    assert (r.status_code, r.json()["version"]) == (200, quote["version"] + 2)


async def test_choosing_does_not_disturb_an_open_form(planner_client, event):
    quote = await add_quote(planner_client, event.id, selected=True)
    path = f"/vendor-quotes/{quote['id']}"
    assert (await planner_client.get(path)).json()["version"] == quote["version"]
    r = await planner_client.put(path, json=quote_data(line("5"), version=quote["version"]))
    assert (r.status_code, r.json()["selected"]) == (200, True)


async def test_of_two_changes_together_one_is_kept(app, real_planner):
    event_id = (await create_event(real_planner))["id"]
    quote = await add_quote(real_planner, event_id)
    path, version = f"/vendor-quotes/{quote['id']}", quote["version"]
    edits = [
        partial(real_planner.put, path, json=quote_data(line(amount), version=version))
        for amount in ("5", "6")
    ]
    first, second = await race(app, event_id, *edits)
    assert (first.status_code, second.status_code) == (200, 409)
    assert (await real_planner.get(path)).json() == first.json()


@pytest.mark.parametrize("change", [{"request_id": "abc"}, {"version": 1}])
async def test_bad_repeat_fields_are_refused(planner_client, event, change):
    r = await planner_client.post(f"/events/{event.id}/vendor-quotes", json=quote_data(**change))
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")
