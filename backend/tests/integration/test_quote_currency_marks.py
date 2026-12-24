"""Uploaded, read, confirmed and chosen: which currency a quote is in, in an INR workspace."""

import pytest

from tests.ai.fake_model import FakeModel, found, item, reading
from tests.quote_helpers import quote_data, read_with, upload


async def read_and_confirm(client, app, event, text: str, claim) -> dict:
    document = (await upload(client, event.id, f"Lakeside\n{text}")).json()
    answer = reading(currency=claim and found(claim, text))
    await read_with(app, FakeModel(answer), document["id"])
    [listed] = (await client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    r = await client.put(f"/vendor-quotes/{listed['id']}", json=quote_data())
    assert r.json()["status"] == "confirmed"
    return r.json()


async def choose(client, quote):
    return await client.put(f"/vendor-quotes/{quote['id']}/selected", json={"selected": True})


@pytest.mark.parametrize(
    "text,claim",
    [
        # The model is right, and the marks alone could be the workspace's.
        ("All prices in Nepalese currency\nTotal Rs. 5,000", "NPR"),
        ("Colombo, Sri Lanka\nTotal Rs. 5,000", "LKR"),
        ("All prices usd\nTotal 5,000\nVisa fee Rs 200", "USD"),
        # Not understood, but not nothing either.
        ("Total Rs. 5,000", "Nepali"),
        # The model says nothing, or the workspace's own.
        ("Total USD 5,000\nVisa fee Rs 200", "INR"),
        ("Total usd 5,000", None),
        ("Total usd 5,000", "INR"),
        ("Item Qty USD\nHall 1 5,000", None),
        ("Hall 5,000\nPayable USD only", None),
        ("Total RM 5,000", None),
        ("Total SLRs 5,000", None),
    ],
)
async def test_a_foreign_quote_cannot_be_chosen(planner_client, event, app, text, claim):
    quote = await read_and_confirm(planner_client, app, event, text, claim)
    assert [p["code"] for p in quote["problems"]] == ["other_currency"]
    r = await choose(planner_client, quote)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "currency_differs")


async def test_a_small_item_cannot_outvote_the_total(planner_client, event, app):
    text = "Lakeside\nTotal USD 5,000\nVisa fee Rs 200"
    document = (await upload(planner_client, event.id, text)).json()
    answer = reading(
        currency=found("INR", "Visa fee Rs 200"),
        total=found("5000.00", "Total USD 5,000"),
        items=[item("Visa fee", "200.00", "Visa fee Rs 200", "other", "other")],
    )
    await read_with(app, FakeModel(answer), document["id"])
    [quote] = (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    await planner_client.put(f"/vendor-quotes/{quote['id']}", json=quote_data())
    r = await choose(planner_client, quote)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "currency_differs")


@pytest.mark.parametrize("claim", ["INR", "Rs", None])
async def test_a_home_quote_in_rs_is_chosen_without_a_question(planner_client, event, app, claim):
    quote = await read_and_confirm(planner_client, app, event, "Total Rs. 5,000/-", claim)
    assert (quote["currency"], quote["problems"]) == ("INR", [])
    assert (await choose(planner_client, quote)).status_code == 200
