"""Trying out numbers on the price screen without saving them."""

import pytest

from tests.factories import add_past_event, completion_data, count_queries
from tests.integration.test_price_builder import price_data, read_price


async def test_preview_replies_like_put_and_saves_nothing(planner_client, session, event):
    await planner_client.patch("/workspaces/me", json={"client_tax_rate": "10"})
    await add_past_event(session, event.id)
    url = f"/events/{event.id}/price"
    before = await read_price(planner_client, event.id)
    body = price_data(
        charge_kind="flat_fee", charge_value="500.5", overrides={"venue": "0", "music": "7"}
    )

    with count_queries() as statements:
        preview = await planner_client.post(f"{url}/preview", json=body)
    assert preview.status_code == 200
    # No lock either, so typing never holds up a save.
    for word in ("INSERT", "UPDATE", "DELETE"):
        assert not any(word in statement for statement in statements)
    assert await read_price(planner_client, event.id) == before

    saved = await planner_client.put(url, json=body)
    assert preview.json() == saved.json() != before


async def test_preview_of_a_partial_price(planner_client, event):
    body = price_data(overrides={"venue": "1000"})
    r = await planner_client.post(f"/events/{event.id}/price/preview", json=body)
    price = r.json()
    assert (price["missing"], price["complete"], price["total"]) == (["catering"], False, None)
    assert price["known_cost"] == "1000.00"
    assert (price["known_charge"], price["known_total"]) == ("200.00", "1200.00")


@pytest.mark.parametrize(
    "changes",
    [
        {"charge_kind": "percent_fee", "charge_value": "100.01"},
        {"charge_value": "-1"},
        {"overrides": {"venue": "1.005"}},
        {"overrides": None},
        {"stage": "booked"},
    ],
)
async def test_bad_preview_is_422(planner_client, event, changes):
    url = f"/events/{event.id}/price/preview"
    r = await planner_client.post(url, json=price_data() | changes)
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")


@pytest.mark.parametrize("final", ["completed", "cancelled"])
async def test_closed_event_has_no_preview(planner_client, event, final):
    url = f"/events/{event.id}"
    if final == "completed":
        r = await planner_client.post(f"{url}/complete", json=completion_data())
    else:
        r = await planner_client.post(f"{url}/stage", json={"stage": "cancelled"})
    r.raise_for_status()
    r = await planner_client.post(f"{url}/price/preview", json=price_data())
    assert (r.status_code, r.json()["error"]["code"]) == (409, "event_closed")


async def test_other_workspace_preview_is_404(other_planner_client, event):
    url = f"/events/{event.id}/price/preview"
    r = await other_planner_client.post(url, json=price_data())
    assert (r.status_code, r.json()["error"]["code"]) == (404, "event_not_found")
