import uuid

import pytest

from tests.ai.fake_model import FakeModel, found, item, reading
from tests.factories import completion_data, create_event
from tests.quote_helpers import add_quote, line, quote_data, read_with, upload


async def test_a_typed_quote_is_saved_as_it_was_typed(planner_client, event):
    body = quote_data(line(), line("-100", service="other"), deposit="450", notes="Call Ravi")
    r = await planner_client.post(f"/events/{event.id}/vendor-quotes", json=body)
    quote = r.json()
    assert (r.status_code, quote["status"], quote["problems"]) == (201, "confirmed", [])
    assert (quote["total"], quote["deposit"], quote["difference"]) == ("900.00", "450.00", "0.00")
    assert (quote["categories"], quote["document_id"]) == (["catering"], None)
    assert (await planner_client.get(f"/vendor-quotes/{quote['id']}")).json() == quote
    [listed] = (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    assert listed == {name: quote[name] for name in listed}


async def test_an_unfinished_quote_can_wait_as_a_draft(planner_client, event):
    body = {"items": [{"description": "Package", "amount": None}]}
    r = await planner_client.post(f"/events/{event.id}/vendor-quotes", json=body)
    blocking = {p["code"] for p in r.json()["problems"] if p["blocking"]}
    assert (r.status_code, r.json()["status"]) == (201, "draft")
    assert blocking == {"no_vendor", "no_amount", "no_category", "no_total"}
    r = await planner_client.put(f"/vendor-quotes/{r.json()['id']}", json=body | {"confirm": True})
    assert (r.status_code, r.json()["error"]["code"]) == (422, "quote_incomplete")
    assert "items.0" in [detail["field"] for detail in r.json()["error"]["details"]]


async def test_a_wrong_total_is_shown_and_never_corrected(planner_client, event):
    body = quote_data(total="1100", confirm=False)
    r = await planner_client.post(f"/events/{event.id}/vendor-quotes", json=body)
    assert (r.json()["total"], r.json()["difference"]) == ("1100.00", "-100.00")
    assert "100.00 under" in r.json()["problems"][0]["message"]


@pytest.mark.parametrize(
    "change",
    [
        {"total": "-1"},
        {"total": "1.234"},
        {"expires_on": "tomorrow"},
        {"vendor_name": "a\nb"},
        {"items": [line(service="flowers")]},
        {"items": [line(description=" ")]},
        {"items": [line()] * 101},
        {"selected": True},
        {"status": "confirmed"},
    ],
)
async def test_bad_values_are_refused(planner_client, event, change):
    body = quote_data() | change
    r = await planner_client.post(f"/events/{event.id}/vendor-quotes", json=body)
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")


async def test_corrections_keep_the_place_in_the_document(planner_client, event, app):
    package = item("Dinner and hall", "6180.00", "Total 6,180.00", category=None, service=None)
    wrong = {"items": [package], "vendor_name": found("Acme", "Not in the text")}
    document = (await upload(planner_client, event.id)).json()
    await read_with(app, FakeModel(reading(**wrong)), document["id"])
    [listed] = (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    path = f"/vendor-quotes/{listed['id']}"
    quote = (await planner_client.get(path)).json()
    assert {"unverified", "no_category"} <= {p["code"] for p in quote["problems"]}

    old = quote["items"][0]["id"]
    # The planner splits the package. Both halves came from the same words.
    items = [line("4180", id=old), line("2000", "venue", "hire", id=old), line("0")]
    body = quote_data(*items, vendor_name="Green Fork", tax_included="yes")
    saved = (await planner_client.put(path, json=body)).json()
    assert (saved["status"], saved["problems"]) == ("confirmed", [])
    words = [i["source"] and i["source"]["words"] for i in saved["items"]]
    assert words[0] == words[1] == quote["items"][0]["source"]["words"]
    assert words[2] is None
    assert (saved["items"][0]["id"], saved["items"][1]["id"] == old) == (old, False)
    assert "vendor_name" not in saved["sources"]


async def test_a_confirmed_quote_cannot_be_broken(planner_client, event):
    quote = await add_quote(planner_client, event.id, selected=True)
    path = f"/vendor-quotes/{quote['id']}"
    quote = (await planner_client.get(path)).json()
    r = await planner_client.put(path, json=quote_data(total="5", confirm=False))
    assert (r.status_code, r.json()["error"]["code"]) == (422, "quote_incomplete")
    assert (await planner_client.get(path)).json() == quote


async def test_only_checked_quotes_can_be_chosen(planner_client, event):
    draft = await add_quote(planner_client, event.id, confirm=False)
    path = f"/vendor-quotes/{draft['id']}/selected"
    r = await planner_client.put(path, json={"selected": True})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "quote_not_confirmed")


async def test_deleting_a_quote_takes_its_document(planner_client, event, app):
    document = (await upload(planner_client, event.id)).json()
    await read_with(app, FakeModel(), document["id"])
    [quote] = (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    assert (await planner_client.delete(f"/vendor-quotes/{quote['id']}")).status_code == 204
    assert (await planner_client.get(f"/documents/{document['id']}")).status_code == 404


async def test_a_confirmed_quote_outlives_its_document(planner_client, event):
    document = (await upload(planner_client, event.id)).json()
    quote = await add_quote(planner_client, event.id, document_id=document["id"])
    assert (await planner_client.delete(f"/documents/{document['id']}")).status_code == 204
    after = (await planner_client.get(f"/vendor-quotes/{quote['id']}")).json()
    assert (after["status"], after["document_id"]) == ("confirmed", None)


async def test_another_workspace_can_do_nothing(planner_client, other_planner_client, event):
    quote = await add_quote(planner_client, event.id)
    path = f"/vendor-quotes/{quote['id']}"
    calls = [
        ("GET", path, None),
        ("PUT", path, quote_data()),
        ("PUT", f"{path}/selected", {"selected": True}),
        ("DELETE", path, None),
        ("GET", f"/events/{event.id}/vendor-quotes", None),
        ("POST", f"/events/{event.id}/vendor-quotes", quote_data()),
        ("GET", f"/events/{event.id}/quote-comparison?category=catering", None),
    ]
    for method, target, body in calls:
        assert (await other_planner_client.request(method, target, json=body)).status_code == 404
    assert (await planner_client.get(path)).json() == quote


async def test_a_strangers_document_cannot_be_used(planner_client, other_planner_client, event):
    document = (await upload(planner_client, event.id)).json()
    theirs = await create_event(other_planner_client)
    body = quote_data(document_id=document["id"])
    r = await other_planner_client.post(f"/events/{theirs['id']}/vendor-quotes", json=body)
    assert (r.status_code, r.json()["error"]["code"]) == (404, "document_not_found")


async def test_a_closed_event_keeps_its_quotes(planner_client, event):
    quote = await add_quote(planner_client, event.id, selected=True)
    r = await planner_client.post(f"/events/{event.id}/complete", json=completion_data())
    assert r.status_code == 200
    r = await planner_client.delete(f"/vendor-quotes/{quote['id']}")
    assert (r.status_code, r.json()["error"]["code"]) == (409, "event_closed")


async def test_an_unknown_quote_is_404(planner_client):
    assert (await planner_client.get(f"/vendor-quotes/{uuid.uuid4()}")).status_code == 404
