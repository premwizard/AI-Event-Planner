"""The event's own category list decides what is priced, quoted and asked for at the end."""

from sqlalchemy import func, select

from app.models.client_quote import PriceOverride
from tests.factories import completion_data, create_event
from tests.integration.test_price_builder import price_data, read_price


async def put_price(client, event_id, **overrides) -> dict:
    body = price_data(charge_value="0", overrides=overrides)
    response = await client.put(f"/events/{event_id}/price", json=body)
    assert response.status_code == 200, response.text
    return response.json()


async def set_categories(client, event_id, *categories) -> dict:
    body = {"needed_categories": list(categories)}
    response = await client.patch(f"/events/{event_id}", json=body)
    assert response.status_code == 200, response.text
    return response.json()


async def needed(client, event_id) -> list[str]:
    return (await client.get(f"/events/{event_id}")).json()["needed_categories"]


def priced(body: dict) -> dict:
    return {line["category"]: line["amount"] for line in body["lines"]}


async def test_removed_category_is_gone_from_price_quote_print_and_completion(
    planner_client, event
):
    await put_price(planner_client, event.id, venue="1000", catering="2000")
    await set_categories(planner_client, event.id, "venue")
    price = await read_price(planner_client, event.id)
    assert (priced(price), price["total"]) == ({"venue": "1000.00"}, "1000.00")

    # Priced again without mentioning the removed category.
    await put_price(planner_client, event.id, venue="1100")
    r = await planner_client.post(f"/events/{event.id}/client-quotes")
    quote = r.json()
    assert (r.status_code, quote["total"]) == (201, "1100.00")
    assert priced(quote["snapshot"]["price"]) == {"venue": "1100.00"}
    printed = (await planner_client.get(f"/client-quotes/{quote['id']}/print")).json()
    assert (printed["services"], printed["total"]) == (["venue"], "1100.00")

    body = {"charged_amount": "1100", "costs": {"venue": "900"}}
    r = await planner_client.post(f"/events/{event.id}/complete", json=body)
    assert (r.status_code, r.json()["costs"]) == (200, {"venue": "900.00"})


async def test_a_category_that_comes_back_has_lost_its_old_amount(planner_client, session, event):
    other = await create_event(planner_client)
    for event_id in (event.id, other["id"]):
        await put_price(planner_client, event_id, venue="1000", catering="2000")
    await set_categories(planner_client, event.id, "venue")
    assert await session.scalar(select(func.count()).select_from(PriceOverride)) == 3
    await set_categories(planner_client, event.id, "venue", "catering")
    assert priced(await read_price(planner_client, event.id)) == {
        "venue": "1000.00",
        "catering": None,
    }
    # The other event keeps both of its amounts.
    assert (await read_price(planner_client, other["id"]))["total"] == "3000.00"


async def test_other_changes_keep_every_amount(planner_client, event):
    before = await put_price(planner_client, event.id, venue="1000", catering="2000")
    r = await planner_client.patch(f"/events/{event.id}", json={"name": "Renamed"})
    assert r.status_code == 200
    assert await read_price(planner_client, event.id) == before


async def test_a_refused_change_keeps_every_amount(planner_client, event):
    before = await put_price(planner_client, event.id, venue="1000", catering="2000")
    body = {"needed_categories": ["venue"], "charge_value": "1000.01"}
    r = await planner_client.patch(f"/events/{event.id}", json=body)
    assert r.status_code == 422
    assert await read_price(planner_client, event.id) == before


async def test_a_priced_category_joins_the_list(planner_client, event):
    await put_price(planner_client, event.id, music="300", photography="50")
    # The planner's own order stays, and new ones follow in the usual order.
    expected = ["venue", "catering", "photography", "music"]
    assert await needed(planner_client, event.id) == expected

    # Taking the amount back keeps the category, which now has no price.
    price = await put_price(planner_client, event.id, venue="1", catering="2", photography="50")
    assert (price["missing"], price["complete"]) == (["music"], False)

    # So finishing the event asks what it cost.
    r = await planner_client.post(f"/events/{event.id}/complete", json=completion_data())
    fields = [item["field"] for item in r.json()["error"]["details"]]
    assert fields == ["body.costs.photography", "body.costs.music"]


async def test_each_event_of_a_workspace_has_its_own_amounts(planner_client, event):
    other = await create_event(planner_client)
    await put_price(planner_client, event.id, venue="1000", catering="2000")
    await put_price(planner_client, other["id"], venue="5", catering="6")
    totals = [(await read_price(planner_client, id))["total"] for id in (event.id, other["id"])]
    assert totals == ["3000.00", "11.00"]


async def test_preview_prices_a_new_category_without_adding_it(planner_client, event):
    body = price_data(overrides={"venue": "1", "catering": "2", "music": "300"})
    r = await planner_client.post(f"/events/{event.id}/price/preview", json=body)
    assert priced(r.json()) == {"venue": "1.00", "catering": "2.00", "music": "300.00"}
    assert await needed(planner_client, event.id) == ["venue", "catering"]
