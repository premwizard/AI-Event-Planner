"""The suggested price of an event, built from past events and the planner's own numbers."""

import uuid
from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import update

from app.models.enums import Category, EventType, Stage
from app.models.event import Event
from app.services import price_builder
from app.services.pricing import is_similar_size
from tests.factories import add_past_event, completion_data, count_queries, create_event

TOTALS = ("cost", "cost_low", "cost_high", "fee", "subtotal", "tax", "total")


def price_data(**changes) -> dict:
    """A valid body for PUT /events/{id}/price."""
    return {"charge_kind": "markup", "charge_value": "20", "overrides": {}} | changes


async def read_price(client, event_id) -> dict:
    response = await client.get(f"/events/{event_id}/price")
    assert response.status_code == 200, response.text
    return response.json()


async def test_price_from_past_events(planner_client, session, event):
    await planner_client.patch("/workspaces/me", json={"client_tax_rate": "10"})
    past = await add_past_event(session, event.id, name="Asha and Dev")
    body = await read_price(planner_client, event.id)
    assert body == {
        "complete": True,
        "charge_kind": "markup",
        "charge_value": "20.00",
        "lines": [
            {
                "category": category,
                "amount": amount,
                "low": amount,
                "high": amount,
                "basis": "past_events",
                "match_count": 1,
                "low_confidence": True,
                "per_guest": per_guest,
                "past_amount": amount,
                "vendors": [],
                "evidence": [
                    {
                        "event_id": str(past.id),
                        "name": "Asha and Dev",
                        "guest_count": 150,
                        "amount": amount,
                        "per_guest": per_guest,
                    }
                ],
            }
            for category, amount, per_guest in (
                ("venue", "3000.00", None),
                ("catering", "4500.00", "30.00"),
            )
        ],
        "cost": "7500.00",
        "cost_low": "7500.00",
        "cost_high": "7500.00",
        "fee": "0.00",
        "subtotal": "9000.00",
        "tax": "900.00",
        "total": "9900.00",
        "missing": [],
        "known_cost": "7500.00",
        "known_charge": "1500.00",
        "known_total": "9900.00",
        "similar_events": [
            {
                "id": str(past.id),
                "name": "Asha and Dev",
                "guest_count": 150,
                "year": 2027,
                "charged_amount": "9000.00",
            }
        ],
    }


async def test_only_completed_events_of_the_type_and_workspace_count(
    planner_client, other_planner_client, session, event
):
    theirs = await create_event(other_planner_client)
    await add_past_event(session, theirs["id"], name="Another workspace")
    await add_past_event(session, event.id, name="Corporate", event_type=EventType.CORPORATE)
    for stage in Stage:
        await add_past_event(session, event.id, name=stage.value, stage=stage)
    body = await read_price(planner_client, event.id)
    assert [past["name"] for past in body["similar_events"]] == ["completed"]


@pytest.mark.parametrize("guests", [1, 7, 10, 13])
async def test_size_filter_agrees_with_the_pricing_rule(planner_client, session, guests):
    current = await create_event(planner_client, guest_count=guests)
    for size in range(1, 21):
        await add_past_event(session, current["id"], guest_count=size)
    # Asked directly, because the pricing module would hide a filter that lets too much in.
    saved = await session.get(Event, uuid.UUID(current["id"]))
    found = await price_builder.find_past_events(session, saved)
    expected = [size for size in range(1, 21) if is_similar_size(guests, size)]
    assert sorted(past.guest_count for past in found) == expected


async def test_only_the_200_latest_events_count(planner_client, session, event):
    # Added newest first, so the order of adding cannot pass for the order of dates.
    for age in range(202):
        day = date(2026, 12, 31) - timedelta(days=age)
        await add_past_event(session, event.id, name=str(age), event_date=day)
    body = await read_price(planner_client, event.id)
    assert [past["name"] for past in body["similar_events"]] == [str(age) for age in range(200)]
    evidence = body["lines"][0]["evidence"]
    assert [past["name"] for past in evidence] == [str(age) for age in reversed(range(200))]


async def test_yearly_increase_uses_the_event_dates(planner_client, session, event):
    await planner_client.patch("/workspaces/me", json={"yearly_increase": "10"})
    await add_past_event(session, event.id, event_date=date(2025, 12, 31))
    body = await read_price(planner_client, event.id)
    assert body["lines"][0]["amount"] == "3630.00"
    assert body["similar_events"][0]["year"] == 2025


async def test_a_completed_event_does_not_feed_its_own_price(planner_client, event):
    url = f"/events/{event.id}/complete"
    (await planner_client.post(url, json=completion_data())).raise_for_status()
    body = await read_price(planner_client, event.id)
    assert (body["similar_events"], body["complete"]) == ([], False)


async def test_missing_amount_leaves_every_total_empty(planner_client, session, event):
    await add_past_event(session, event.id, costs={"venue": "3000"})
    body = await read_price(planner_client, event.id)
    assert body["complete"] is False
    assert [body[name] for name in TOTALS] == [None] * len(TOTALS)
    assert [line["basis"] for line in body["lines"]] == ["past_events", "missing"]


async def test_put_replaces_the_charge_and_every_override(planner_client, event):
    url = f"/events/{event.id}/price"
    first = price_data(overrides={"venue": "1000", "catering": "2000", "music": "300"})
    assert (await planner_client.put(url, json=first)).json()["total"] == "3960.00"

    # Music joined the event's list with the first save, so it needs an amount here too.
    second = price_data(
        charge_kind="flat_fee",
        charge_value="500",
        overrides={"catering": "0", "venue": "1000.50", "music": "0"},
    )
    r = await planner_client.put(url, json=second)
    assert r.status_code == 200
    body = r.json()
    assert (body["charge_kind"], body["charge_value"]) == ("flat_fee", "500.00")
    assert [(line["category"], line["amount"]) for line in body["lines"]] == [
        ("venue", "1000.50"),
        # Zero is a real amount: this category is free.
        ("catering", "0.00"),
        ("music", "0.00"),
    ]
    assert (body["fee"], body["total"], body["complete"]) == ("500.00", "1500.50", True)
    assert await read_price(planner_client, event.id) == body
    saved = (await planner_client.get(f"/events/{event.id}")).json()
    assert (saved["charge_kind"], saved["charge_value"]) == ("flat_fee", "500.00")


async def test_no_cost_is_dropped_when_its_category_is_not_needed(
    planner_client, event, monkeypatch
):
    async def selected(session, event):
        return {Category.DECOR: Decimal("50"), Category.VENUE: Decimal("100")}

    monkeypatch.setattr(price_builder, "selected_quote_totals", selected)
    overrides = {"other": "7", "photography": "10", "catering": "20"}
    r = await planner_client.put(
        f"/events/{event.id}/price", json=price_data(charge_value="0", overrides=overrides)
    )
    body = r.json()
    assert [(line["category"], line["basis"]) for line in body["lines"]] == [
        ("venue", "selected_quote"),
        ("catering", "override"),
        ("photography", "override"),
        ("decor", "selected_quote"),
        ("other", "override"),
    ]
    assert body["total"] == "187.00"


async def test_no_vendor_quotes_are_selected_yet(session, event):
    saved = await session.get(Event, uuid.UUID(event.id))
    assert await price_builder.selected_quote_totals(session, saved) == {}


@pytest.mark.parametrize(
    "changes",
    [
        {"charge_value": "-1"},
        {"charge_value": "1000.01"},
        {"charge_kind": "percent_fee", "charge_value": "100.01"},
        {"charge_kind": None},
        {"overrides": None},
        {"overrides": {"venue": "-1"}},
        {"overrides": {"venue": "1.005"}},
        {"overrides": {"venue": None}},
        {"overrides": {"magic": "1"}},
        {"stage": "booked"},
    ],
)
async def test_bad_price_is_422_and_changes_nothing(planner_client, event, changes):
    url = f"/events/{event.id}/price"
    good = price_data(overrides={"venue": "1000", "catering": "2000"})
    before = (await planner_client.put(url, json=good)).json()
    r = await planner_client.put(url, json=good | changes)
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")
    assert await read_price(planner_client, event.id) == before


async def test_put_needs_every_field(planner_client, event):
    # A forgotten field must not silently delete the saved overrides.
    for name in price_data():
        body = price_data()
        del body[name]
        r = await planner_client.put(f"/events/{event.id}/price", json=body)
        assert r.status_code == 422


@pytest.mark.parametrize("final", ["completed", "cancelled"])
async def test_closed_event_keeps_its_price(planner_client, event, final):
    url = f"/events/{event.id}"
    amounts = price_data(overrides={"venue": "1", "catering": "2"})
    before = (await planner_client.put(f"{url}/price", json=amounts)).json()
    if final == "completed":
        r = await planner_client.post(f"{url}/complete", json=completion_data())
    else:
        r = await planner_client.post(f"{url}/stage", json={"stage": "cancelled"})
    r.raise_for_status()
    r = await planner_client.put(f"{url}/price", json=price_data())
    assert (r.status_code, r.json()["error"]["code"]) == (409, "event_closed")
    assert await read_price(planner_client, event.id) == before


async def test_other_workspace_price_is_404(planner_client, other_planner_client, event):
    before = await read_price(planner_client, event.id)
    url = f"/events/{event.id}/price"
    attempts = [
        await other_planner_client.get(url),
        await other_planner_client.put(url, json=price_data(overrides={"venue": "1"})),
    ]
    assert [r.status_code for r in attempts] == [404, 404]
    assert {r.json()["error"]["code"] for r in attempts} == {"event_not_found"}
    assert await read_price(planner_client, event.id) == before


async def test_query_count_does_not_grow_with_past_events(planner_client, session, event):
    counts = []
    for added, expected in ((3, 3), (47, 50)):
        for _ in range(added):
            await add_past_event(session, event.id)
        with count_queries() as statements:
            body = await read_price(planner_client, event.id)
        assert len(body["similar_events"]) == expected
        counts.append(len(statements))
    assert counts[0] == counts[1] > 0


async def test_event_that_cannot_be_priced_is_not_a_server_error(planner_client, session, event):
    # The API refuses such an event, so only a direct change to the data can make one.
    broken = update(Event).where(Event.id == uuid.UUID(event.id)).values(needed_categories=[])
    await session.execute(broken)
    await session.commit()
    r = await planner_client.get(f"/events/{event.id}/price")
    assert (r.status_code, r.json()["error"]["code"]) == (409, "price_unavailable")
