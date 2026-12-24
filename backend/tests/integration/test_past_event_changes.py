"""Correcting and deleting past events."""

import uuid
from functools import partial

import pytest
from sqlalchemy import func, select

from app.models.event import Event, EventCost, EventTask
from tests.factories import completion_data, create_event
from tests.integration.test_past_events import BODY, add, listed
from tests.locks import race

CORRECTED = {
    "name": "Rao and Iyer",
    "event_type": "corporate",
    "event_date": "2024-11-05",
    "guest_count": 90,
    "charged_amount": "9000.00",
    "costs": {"venue": "10.00", "decor": "20.00"},
}


async def complete_with_quote(client) -> tuple[dict, dict]:
    """An event finished in the app, and the client quote saved for it before that."""
    event = await create_event(client)
    url = f"/events/{event['id']}"
    price = {
        "charge_kind": "markup",
        "charge_value": "0",
        "overrides": {"venue": "1", "catering": "2"},
    }
    (await client.put(f"{url}/price", json=price)).raise_for_status()
    quote = await client.post(f"{url}/client-quotes")
    quote.raise_for_status()
    done = await client.post(f"{url}/complete", json=completion_data())
    done.raise_for_status()
    return done.json(), quote.json()


async def test_put_replaces_the_whole_record(planner_client):
    created = await add(planner_client)
    other = await add(planner_client, name="Untouched")
    r = await planner_client.put(f"/past-events/{created['id']}", json=CORRECTED)
    assert (r.status_code, r.json()) == (200, CORRECTED | {"id": created["id"]})
    # Same id, new date, and the other event is as it was.
    assert (await listed(planner_client))["items"] == [other, r.json()]
    saved = (await planner_client.get(f"/events/{created['id']}")).json()
    assert (saved["stage"], saved["needed_categories"]) == ("completed", ["venue", "decor"])

    # Leaving the amount out clears it, as this replaces everything.
    body = {name: value for name, value in BODY.items() if name != "charged_amount"}
    r = await planner_client.put(f"/past-events/{created['id']}", json=body)
    assert (r.json()["name"], r.json()["charged_amount"]) == ("Rao", None)


async def test_put_corrects_an_event_finished_in_the_app(planner_client):
    event, quote = await complete_with_quote(planner_client)
    r = await planner_client.put(f"/past-events/{event['id']}", json=CORRECTED)
    assert r.status_code == 200
    saved = (await planner_client.get(f"/events/{event['id']}")).json()
    used = ["venue", "decor"]
    assert saved == event | CORRECTED | {"needed_categories": used, "cost_categories": used}
    assert saved["client_name"] == "Meera"
    assert (await planner_client.get(f"/client-quotes/{quote['id']}")).json() == quote


async def test_corrected_costs_reach_the_next_price(planner_client, event):
    created = await add(planner_client, event_date="2026-02-10", costs={"venue": "42000"})
    url = f"/events/{event.id}/price"
    assert (await planner_client.get(url)).json()["lines"][0]["amount"] == "42000.00"
    fixed = BODY | {"event_date": "2026-02-10", "costs": {"venue": "4200"}}
    (await planner_client.put(f"/past-events/{created['id']}", json=fixed)).raise_for_status()
    assert (await planner_client.get(url)).json()["lines"][0]["amount"] == "4200.00"


@pytest.mark.parametrize(
    "change,field,message",
    [
        ({"event_date": "2099-01-01"}, "body.event_date", "cannot be in the future"),
        ({"costs": {}}, "body.costs", "Add at least one cost"),
        ({"client_name": "Rao"}, "body.client_name", "not one we recognise"),
    ],
)
async def test_bad_correction_changes_nothing(planner_client, change, field, message):
    created = await add(planner_client)
    r = await planner_client.put(f"/past-events/{created['id']}", json=CORRECTED | change)
    assert r.status_code == 422
    [detail] = r.json()["error"]["details"]
    assert detail["field"] == field
    assert message in detail["message"]
    assert (await listed(planner_client))["items"] == [created]


async def test_delete_removes_the_event_and_its_costs(planner_client, session):
    created, other = await add(planner_client), await add(planner_client, name="Other")
    r = await planner_client.delete(f"/past-events/{created['id']}")
    assert (r.status_code, r.content) == (204, b"")
    assert (await listed(planner_client))["items"] == [other]
    left = select(func.count()).select_from(EventCost)
    left = left.where(EventCost.event_id == uuid.UUID(created["id"]))
    assert await session.scalar(left) == 0
    r = await planner_client.delete(f"/past-events/{created['id']}")
    assert (r.status_code, r.json()["error"]["code"]) == (404, "event_not_found")


async def test_delete_takes_the_tasks_of_an_event_finished_in_the_app(planner_client, session):
    event = await create_event(planner_client)
    url = f"/events/{event['id']}/complete"
    (await planner_client.post(url, json=completion_data())).raise_for_status()
    assert (await planner_client.delete(f"/past-events/{event['id']}")).status_code == 204
    assert await session.scalar(select(func.count()).select_from(EventTask)) == 0


async def test_an_event_with_client_quotes_cannot_be_deleted(planner_client):
    event, quote = await complete_with_quote(planner_client)
    r = await planner_client.delete(f"/past-events/{event['id']}")
    assert (r.status_code, r.json()["error"]["code"]) == (409, "past_event_in_use")
    assert (await planner_client.get(f"/events/{event['id']}")).json() == event
    assert (await planner_client.get(f"/client-quotes/{quote['id']}")).json() == quote


async def attempts(client, event_id) -> list:
    url = f"/past-events/{event_id}"
    return [await client.put(url, json=CORRECTED), await client.delete(url)]


async def test_an_event_that_goes_on_is_no_past_event(planner_client, event):
    before = (await planner_client.get(f"/events/{event.id}")).json()
    for r in await attempts(planner_client, event.id):
        assert (r.status_code, r.json()["error"]["code"]) == (404, "event_not_found")
    assert (await planner_client.get(f"/events/{event.id}")).json() == before


async def test_a_cancelled_event_can_be_deleted_but_not_corrected(planner_client, event):
    body = {"stage": "cancelled"}
    (await planner_client.post(f"/events/{event.id}/stage", json=body)).raise_for_status()
    corrected, deleted = await attempts(planner_client, event.id)
    assert (corrected.status_code, deleted.status_code) == (404, 204)
    assert (await planner_client.get(f"/events/{event.id}")).status_code == 404


async def test_another_workspaces_past_event_is_404(planner_client, other_planner_client):
    created = await add(planner_client)
    for r in await attempts(other_planner_client, created["id"]):
        assert (r.status_code, r.json()["error"]["code"]) == (404, "event_not_found")
    assert (await listed(planner_client))["items"] == [created]


async def test_login_is_required(client):
    assert [r.status_code for r in await attempts(client, uuid.uuid4())] == [401, 401]


async def test_corrections_at_once_do_not_mix(app, real_planner):
    created = await add(real_planner)
    url = f"/past-events/{created['id']}"
    second = CORRECTED | {"costs": {"music": "5.00", "venue": "6.00"}}
    replies = await race(
        app,
        created["id"],
        partial(real_planner.put, url, json=CORRECTED),
        partial(real_planner.put, url, json=second),
    )
    assert [r.status_code for r in replies] == [200, 200]
    assert (await listed(real_planner))["items"] == [second | {"id": created["id"]}]
    async with app.state.sessions() as session:
        event = await session.get(Event, uuid.UUID(created["id"]))
        assert len(event.cost_rows) == 2
