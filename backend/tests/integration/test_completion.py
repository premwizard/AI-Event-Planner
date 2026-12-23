"""Stage changes and finishing an event."""

import uuid
from functools import partial

import pytest
from sqlalchemy import func, select

from app.models.event import EventCost
from tests.factories import completion_data, create_event
from tests.locks import race


async def test_stage_moves_and_cancels(planner_client, event):
    url = f"/events/{event.id}/stage"
    for stage in ("booked", "quoted", "event_week", "cancelled"):
        r = await planner_client.post(url, json={"stage": stage})
        assert (r.status_code, r.json()["event"]["stage"]) == (200, stage)


async def test_completed_is_not_reachable_through_stage(planner_client, event):
    r = await planner_client.post(f"/events/{event.id}/stage", json={"stage": "completed"})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "use_complete")


async def test_complete_stores_costs_amount_and_stage(planner_client, event):
    body = completion_data()
    body["costs"]["music"] = "100"
    r = await planner_client.post(f"/events/{event.id}/complete", json=body)
    assert r.status_code == 200
    saved = (await planner_client.get(f"/events/{event.id}")).json()
    assert saved == r.json()
    assert (saved["stage"], saved["charged_amount"]) == ("completed", "9000.00")
    assert saved["costs"] == {"venue": "3000.00", "catering": "4500.50", "music": "100.00"}


async def test_complete_requires_every_needed_cost(planner_client, event):
    url = f"/events/{event.id}/complete"
    r = await planner_client.post(url, json={"charged_amount": "9000", "costs": {"venue": "1"}})
    assert r.status_code == 422
    assert [item["field"] for item in r.json()["error"]["details"]] == ["body.costs.catering"]
    saved = (await planner_client.get(f"/events/{event.id}")).json()
    assert (saved["stage"], saved["charged_amount"], saved["costs"]) == ("inquiry", None, {})


@pytest.mark.parametrize(
    "changes",
    [
        {"charged_amount": None},
        {"charged_amount": "-1"},
        {"charged_amount": "1.005"},
        {"charged_amount": "10000000000"},
        {"costs": {"venue": "-1", "catering": "1"}},
        {"costs": {"venue": "NaN", "catering": "1"}},
        {"costs": {"magic": "1"}},
    ],
)
async def test_bad_completion_is_422(planner_client, event, changes):
    body = completion_data(**changes)
    r = await planner_client.post(f"/events/{event.id}/complete", json=body)
    assert r.status_code == 422


@pytest.mark.parametrize("final", ["completed", "cancelled"])
async def test_closed_event_cannot_change(planner_client, event, final):
    url = f"/events/{event.id}"
    if final == "completed":
        await planner_client.post(f"{url}/complete", json=completion_data())
    else:
        await planner_client.post(f"{url}/stage", json={"stage": "cancelled"})

    attempts = [
        await planner_client.patch(url, json={"name": "New"}),
        await planner_client.post(f"{url}/stage", json={"stage": "planning"}),
        await planner_client.post(f"{url}/complete", json=completion_data()),
    ]
    assert [r.status_code for r in attempts] == [409, 409, 409]
    assert (await planner_client.get(url)).json()["stage"] == final


@pytest.mark.parametrize("day,status", [("2027-03-21", 200), ("2027-03-22", 409)])
async def test_an_event_still_ahead_cannot_be_completed(planner_client, day, status):
    # Today is 2027-03-20 in UTC, so somewhere it is already the 21st.
    created = await create_event(planner_client, event_date=day)
    url = f"/events/{created['id']}"
    r = await planner_client.post(f"{url}/complete", json=completion_data())
    assert r.status_code == status
    if status == 409:
        assert r.json()["error"]["code"] == "event_not_finished"
        assert (await planner_client.get(url)).json() == created


async def test_two_completions_at_once(app, real_planner):
    event_id = (await create_event(real_planner))["id"]
    url = f"/events/{event_id}/complete"
    complete = partial(real_planner.post, url, json=completion_data())
    replies = await race(app, event_id, complete, complete)

    assert sorted(r.status_code for r in replies) == [200, 409]
    async with app.state.sessions() as session:
        query = select(func.count()).select_from(EventCost)
        query = query.where(EventCost.event_id == uuid.UUID(event_id))
        assert await session.scalar(query) == 2
