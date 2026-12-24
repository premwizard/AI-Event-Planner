"""Saved client quotes: numbered snapshots, and the page the client sees."""

import uuid
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models.client_quote import ClientQuote, PriceOverride
from app.models.event import Event
from app.models.workspace import Workspace
from tests.factories import add_past_event, completion_data, create_event

PRINT_FIELDS = {
    "business_name",
    "client_name",
    "event_name",
    "event_date",
    "guest_count",
    "currency",
    "services",
    "planning_fee",
    "tax",
    "total",
    "version",
    "created_at",
}


async def set_price(client, event_id, **changes) -> None:
    body = {
        "charge_kind": "markup",
        "charge_value": "20",
        "overrides": {"venue": "1000", "catering": "2000"},
    }
    (await client.put(f"/events/{event_id}/price", json=body | changes)).raise_for_status()


async def save_quote(client, event_id) -> dict:
    response = await client.post(f"/events/{event_id}/client-quotes")
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
async def priced_event(planner_client, event):
    """An event with an amount for every category, so its price is complete."""
    await planner_client.patch("/workspaces/me", json={"client_tax_rate": "10"})
    await set_price(planner_client, event.id)
    return event


@pytest.fixture
async def markup_quote(planner_client, priced_event):
    return SimpleNamespace(**await save_quote(planner_client, priced_event.id))


async def test_saved_quote_holds_the_whole_price(planner_client, priced_event):
    price = (await planner_client.get(f"/events/{priced_event.id}/price")).json()
    created = await save_quote(planner_client, priced_event.id)
    assert (created["version"], created["total"]) == (1, "3960.00")
    assert created["event_id"] == priced_event.id
    snapshot = created["snapshot"]
    # These are for the price screen only. A saved quote has its similar events.
    for line in price["lines"]:
        del line["evidence"], line["per_guest"], line["past_amount"], line["vendors"]
        del line["tax_not_stated"]
    assert "known_total" not in snapshot["price"]
    assert snapshot["price"] == {name: price[name] for name in snapshot["price"]}
    del snapshot["price"]
    assert snapshot == {
        "business_name": "Asha Events",
        "currency": "INR",
        "client_name": "Meera",
        "event_name": "Meera and Ravi",
        "event_type": "wedding",
        "event_date": "2027-03-20",
        "guest_count": 150,
        "charge_kind": "markup",
        "charge_value": "20.00",
        "client_tax_rate": "10.00",
        "format": 1,
        "yearly_increase": "0.00",
        "similar_events": [],
    }


async def test_money_in_the_snapshot_is_stored_as_text(session, markup_quote):
    quote = await session.get(ClientQuote, uuid.UUID(markup_quote.id))
    price = quote.snapshot["price"]
    assert (price["total"], price["lines"][0]["amount"]) == ("3960.00", "1000.00")


async def test_snapshot_explains_its_estimates(planner_client, session, event):
    await planner_client.patch("/workspaces/me", json={"yearly_increase": "5"})
    await add_past_event(session, event.id, name="Asha and Dev")
    price = (await planner_client.get(f"/events/{event.id}/price")).json()
    quote = await save_quote(planner_client, event.id)
    assert quote["snapshot"]["yearly_increase"] == "5.00"
    assert quote["snapshot"]["similar_events"] == price["similar_events"]
    assert [past["name"] for past in price["similar_events"]] == ["Asha and Dev"]

    r = await planner_client.get(f"/client-quotes/{quote['id']}/print")
    assert set(r.json()) == PRINT_FIELDS
    assert "Asha and Dev" not in r.text


async def test_later_changes_leave_a_saved_quote_alone(planner_client, priced_event, markup_quote):
    urls = [f"/client-quotes/{markup_quote.id}", f"/client-quotes/{markup_quote.id}/print"]
    before = [(await planner_client.get(url)).json() for url in urls]
    assert before[0]["total"] == before[1]["total"] == "3960.00"

    await set_price(
        planner_client,
        priced_event.id,
        charge_kind="flat_fee",
        charge_value="1",
        overrides={"venue": "5", "catering": "6", "music": "7"},
    )
    event_changes = {"name": "New", "client_name": "New", "guest_count": 9}
    event_changes |= {"event_date": "2028-01-01", "needed_categories": ["decor"]}
    r = await planner_client.patch(f"/events/{priced_event.id}", json=event_changes)
    r.raise_for_status()
    workspace_changes = {"business_name": "New", "client_tax_rate": "50"}
    (await planner_client.patch("/workspaces/me", json=workspace_changes)).raise_for_status()

    assert [(await planner_client.get(url)).json() for url in urls] == before


async def test_print_view_hides_internal_numbers(planner_client, markup_quote):
    r = await planner_client.get(f"/client-quotes/{markup_quote.id}/print")
    body = r.json()
    assert set(body) == PRINT_FIELDS
    assert body["planning_fee"] is None
    assert body["services"] == ["venue", "catering"]
    assert (body["tax"], body["total"], body["version"]) == ("360.00", "3960.00", 1)
    assert (body["business_name"], body["client_name"]) == ("Asha Events", "Meera")
    assert (body["event_name"], body["event_date"]) == ("Meera and Ravi", "2027-03-20")
    assert (body["guest_count"], body["currency"]) == (150, "INR")
    assert body["created_at"] == markup_quote.created_at
    # Vendor costs, their sum, the marked-up subtotal, the markup and its name.
    for secret in ("1000.00", "2000.00", "3000.00", "3600.00", "600.00", "markup"):
        assert secret not in r.text


@pytest.mark.parametrize(
    "kind,value,fee", [("flat_fee", "500", "500.00"), ("percent_fee", "10", "300.00")]
)
async def test_print_view_shows_a_fee(planner_client, priced_event, kind, value, fee):
    await set_price(planner_client, priced_event.id, charge_kind=kind, charge_value=value)
    quote = await save_quote(planner_client, priced_event.id)
    body = (await planner_client.get(f"/client-quotes/{quote['id']}/print")).json()
    assert body["planning_fee"] == fee


async def test_services_follow_the_priced_categories(planner_client, priced_event):
    overrides = {"music": "0", "catering": "2", "venue": "1"}
    await set_price(planner_client, priced_event.id, overrides=overrides)
    quote = await save_quote(planner_client, priced_event.id)
    body = (await planner_client.get(f"/client-quotes/{quote['id']}/print")).json()
    assert body["services"] == ["venue", "catering", "music"]


async def test_incomplete_price_cannot_be_saved(planner_client, event):
    await set_price(planner_client, event.id, overrides={"venue": "1000"})
    r = await planner_client.post(f"/events/{event.id}/client-quotes")
    assert (r.status_code, r.json()["error"]["code"]) == (409, "price_incomplete")
    assert [item["field"] for item in r.json()["error"]["details"]] == ["catering"]
    page = (await planner_client.get(f"/events/{event.id}/client-quotes")).json()
    assert page == {"items": [], "next_cursor": None}


async def test_total_too_large_to_store_is_409(planner_client, event):
    overrides = {"venue": "9999999999.99", "catering": "1"}
    await set_price(planner_client, event.id, overrides=overrides)
    r = await planner_client.post(f"/events/{event.id}/client-quotes")
    assert (r.status_code, r.json()["error"]["code"]) == (409, "price_too_large")


@pytest.mark.parametrize("final", ["completed", "cancelled"])
async def test_closed_event_takes_no_new_quote(planner_client, priced_event, markup_quote, final):
    url = f"/events/{priced_event.id}"
    if final == "completed":
        r = await planner_client.post(f"{url}/complete", json=completion_data())
    else:
        r = await planner_client.post(f"{url}/stage", json={"stage": "cancelled"})
    r.raise_for_status()
    r = await planner_client.post(f"{url}/client-quotes")
    assert (r.status_code, r.json()["error"]["code"]) == (409, "event_closed")
    # What was saved before stays readable.
    quote_url = f"/client-quotes/{markup_quote.id}"
    for path in (f"{url}/client-quotes", quote_url, f"{quote_url}/print"):
        assert (await planner_client.get(path)).status_code == 200


async def test_list_is_newest_first_in_pages(planner_client, priced_event):
    other = await create_event(planner_client)
    await set_price(planner_client, other["id"])
    await save_quote(planner_client, other["id"])
    for _ in range(3):
        await save_quote(planner_client, priced_event.id)

    url = f"/events/{priced_event.id}/client-quotes"
    first = (await planner_client.get(f"{url}?limit=2")).json()
    second = (await planner_client.get(f"{url}?limit=2&cursor={first['next_cursor']}")).json()
    assert [item["version"] for item in first["items"]] == [3, 2]
    assert [item["version"] for item in second["items"]] == [1]
    assert second["next_cursor"] is None
    assert set(first["items"][0]) == {"id", "version", "total", "created_at"}


async def test_cursor_from_another_events_quotes_is_400(planner_client, priced_event):
    other = await create_event(planner_client)
    await set_price(planner_client, other["id"])
    for event_id in (priced_event.id, other["id"]):
        for _ in range(2):
            await save_quote(planner_client, event_id)
    page = (await planner_client.get(f"/events/{other['id']}/client-quotes?limit=1")).json()
    url = f"/events/{priced_event.id}/client-quotes?cursor={page['next_cursor']}"
    r = await planner_client.get(url)
    assert (r.status_code, r.json()["error"]["code"]) == (400, "invalid_cursor")


@pytest.mark.parametrize("query,status", [("cursor=damaged", 400), ("limit=0", 422)])
async def test_bad_page_request(planner_client, event, query, status):
    r = await planner_client.get(f"/events/{event.id}/client-quotes?{query}")
    assert r.status_code == status


async def test_other_workspace_quotes_are_404(
    planner_client, other_planner_client, priced_event, markup_quote
):
    event_url = f"/events/{priced_event.id}/client-quotes"
    quote_url = f"/client-quotes/{markup_quote.id}"
    attempts = [
        ("POST", event_url, "event_not_found"),
        ("GET", event_url, "event_not_found"),
        ("GET", quote_url, "client_quote_not_found"),
        ("GET", f"{quote_url}/print", "client_quote_not_found"),
    ]
    for method, url, code in attempts:
        r = await other_planner_client.request(method, url)
        assert (r.status_code, r.json()["error"]["code"]) == (404, code)
    assert len((await planner_client.get(event_url)).json()["items"]) == 1


async def test_rows_cannot_join_another_workspaces_event(session, event, other_planner_client):
    owner = (await session.get(Event, uuid.UUID(event.id))).workspace_id
    stranger = await session.scalar(select(Workspace.id).where(Workspace.id != owner).limit(1))
    ids = {"event_id": uuid.UUID(event.id), "workspace_id": stranger}
    rows = [
        PriceOverride(**ids, category="venue", amount=1),
        ClientQuote(**ids, version=1, total=1, snapshot={}),
    ]
    for row in rows:
        with pytest.raises(IntegrityError, match="fk_"):
            async with session.begin_nested():
                session.add(row)
