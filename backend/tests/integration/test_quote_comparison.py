import pytest

from tests.factories import add_past_event, count_queries
from tests.quote_helpers import add_quote, line, quote_data


@pytest.fixture
def compare(planner_client, event):
    async def read(category="catering"):
        path = f"/events/{event.id}/quote-comparison?category={category}"
        return (await planner_client.get(path)).json()

    return read


async def price(client, event) -> dict:
    return (await client.get(f"/events/{event.id}/price")).json()


def line_of(body, category) -> dict:
    return next(line for line in body["lines"] if line["category"] == category)


async def test_vendors_stand_side_by_side(planner_client, event, session, compare):
    await add_past_event(session, event.id)
    await add_quote(planner_client, event.id, line("3000"), line("600", service="staff"))
    more = {"vendor_name": "Green Fork", "tax_included": "no", "tax_amount": "300"}
    await add_quote(planner_client, event.id, line("4500"), total="4800", deposit="2400", **more)
    await add_quote(planner_client, event.id, line(category="music", service="sound"))
    await add_quote(planner_client, event.id, confirm=False)
    body = await compare()
    assert (body["guest_count"], body["drafts"]) == (150, 1)
    assert (body["past_amount"], body["past_per_guest"], body["past_count"]) == (
        "4500.00",
        "30.00",
        1,
    )
    assert body["services"] == ["food", "staff"]
    first, second = body["quotes"]
    assert (first["category_amount"], first["per_guest"]) == ("3600.00", "24.00")
    assert (first["past_difference"], first["tax_amount"]) == ("-900.00", None)
    assert first["services"] == {"food": "3000.00", "staff": "600.00"}
    # Per guest with the added tax too, or a vendor with tax on top would look cheaper.
    assert (second["category_amount"], second["per_guest"]) == ("4800.00", "32.00")
    assert second["past_difference"] == "300.00"
    assert (second["tax_amount"], second["deposit_percent"]) == ("300.00", 50)
    assert "staff" not in second["services"]


async def test_an_empty_comparison_still_shows_the_past(event, session, compare):
    await add_past_event(session, event.id)
    body = await compare()
    assert (body["quotes"], body["past_amount"], body["drafts"]) == ([], "4500.00", 0)


async def test_the_past_is_shown_for_a_category_the_event_did_not_list(
    planner_client, event, session, compare
):
    await add_past_event(session, event.id, costs={"venue": "3000", "music": "900"})
    quote = await add_quote(planner_client, event.id, line("700", "music", "sound"))
    before = await compare("music")
    assert (before["past_amount"], before["past_count"]) == ("900.00", 1)
    assert before["quotes"][0]["past_difference"] == "-200.00"
    # The price itself still covers only what the event needs.
    lines = (await price(planner_client, event))["lines"]
    assert [line["category"] for line in lines] == ["venue", "catering"]
    path = f"/vendor-quotes/{quote['id']}/selected"
    await planner_client.put(path, json={"selected": True})
    after = await compare("music")
    assert after["quotes"][0].pop("selected") != before["quotes"][0].pop("selected")
    assert after == before


@pytest.mark.parametrize(
    "tax,missing",
    [
        ({"tax_included": "yes"}, False),
        ({"tax_included": "unknown"}, True),
        ({"tax_included": "no"}, True),
        ({"tax_included": "no", "tax_amount": "10", "total": "1010"}, False),
        ({"tax_included": "unknown", "tax_amount": "10", "total": "1010"}, False),
    ],
)
async def test_the_price_says_when_a_vendors_tax_is_not_in_it(planner_client, event, tax, missing):
    await add_quote(planner_client, event.id, selected=True, **tax)
    body = await price(planner_client, event)
    assert line_of(body, "catering")["tax_not_stated"] is missing
    assert line_of(body, "venue")["tax_not_stated"] is False
    typed = {"charge_kind": "markup", "charge_value": "20", "overrides": {"catering": "5"}}
    path = f"/events/{event.id}/price"
    # The planner's own amount is what it is.
    preview = (await planner_client.post(f"{path}/preview", json=typed)).json()
    assert line_of(preview, "catering")["tax_not_stated"] is False
    typed["overrides"] = {}
    saved = (await planner_client.put(path, json=typed)).json()
    assert line_of(saved, "catering")["tax_not_stated"] is missing


async def test_amounts_and_vendor_names_come_from_one_read(planner_client, event):
    """Two reads could show one vendor's amount with another vendor's name."""
    await add_quote(planner_client, event.id, selected=True)
    with count_queries() as statements:
        await price(planner_client, event)
    assert sum("vendor_quotes.vendor_name" in statement for statement in statements) == 1


async def test_a_package_counts_once_in_each_category(planner_client, event, compare):
    package = [line("2000", "venue", "hire"), line("3000")]
    tax = {"tax_included": "no", "tax_amount": "500", "total": "5500"}
    await add_quote(planner_client, event.id, *package, selected=True, **tax)
    assert (await compare("venue"))["quotes"][0]["category_amount"] == "2200.00"
    assert (await compare())["quotes"][0]["category_amount"] == "3300.00"
    body = await price(planner_client, event)
    assert body["cost"] == "5500.00"
    assert line_of(body, "venue")["vendors"] == ["Saffron Table"]


async def test_choosing_changes_the_live_price(planner_client, event, session):
    await add_past_event(session, event.id)
    before = await price(planner_client, event)
    assert (line_of(before, "catering")["basis"], before["cost"]) == ("past_events", "7500.00")
    quote = await add_quote(planner_client, event.id, line("4000"), selected=True)
    after = await price(planner_client, event)
    catering = line_of(after, "catering")
    assert (catering["basis"], catering["amount"]) == ("selected_quote", "4000.00")
    assert (catering["vendors"], catering["past_amount"]) == (["Saffron Table"], "4500.00")
    assert after["cost"] == "7000.00"
    path = f"/vendor-quotes/{quote['id']}/selected"
    assert (await planner_client.put(path, json={"selected": False})).status_code == 200
    assert await price(planner_client, event) == before


async def test_two_vendors_add_up_and_the_same_thing_twice_is_named(planner_client, event, compare):
    await add_quote(
        planner_client, event.id, line("1000"), line("50", service="delivery"), selected=True
    )
    assert (await compare())["paid_twice"] == []
    second = [line("300", service="desserts"), line("200"), line("10", service="delivery")]
    await add_quote(planner_client, event.id, *second, vendor_name="Mithai", selected=True)
    assert (await compare())["paid_twice"] == ["food"]
    catering = line_of(await price(planner_client, event), "catering")
    assert (catering["amount"], catering["vendors"]) == ("1560.00", ["Saffron Table", "Mithai"])


async def test_a_chosen_category_the_event_did_not_list_is_priced(planner_client, event):
    await add_quote(planner_client, event.id, line("700", "music", "sound"), selected=True)
    assert line_of(await price(planner_client, event), "music")["amount"] == "700.00"


async def test_a_typed_amount_wins_over_the_chosen_quote(planner_client, event):
    await add_quote(planner_client, event.id, selected=True)
    body = {"charge_kind": "markup", "charge_value": "20", "overrides": {"catering": "5"}}
    saved = (await planner_client.put(f"/events/{event.id}/price", json=body)).json()
    assert line_of(saved, "catering")["basis"] == "override"


@pytest.mark.parametrize("change", ["edit", "delete", "unselect"])
async def test_a_saved_client_quote_never_changes(planner_client, event, session, change):
    await add_past_event(session, event.id)
    quote = await add_quote(planner_client, event.id, line("4000"), selected=True)
    saved = (await planner_client.post(f"/events/{event.id}/client-quotes")).json()
    assert "Saffron" not in str(saved)
    path = f"/vendor-quotes/{quote['id']}"
    if change == "edit":
        r = await planner_client.put(path, json=quote_data(line("9000")))
    elif change == "delete":
        r = await planner_client.delete(path)
    else:
        r = await planner_client.put(f"{path}/selected", json={"selected": False})
    assert r.status_code < 300
    assert (await price(planner_client, event))["cost"] != saved["snapshot"]["price"]["cost"]
    assert (await planner_client.get(f"/client-quotes/{saved['id']}")).json() == saved


async def test_more_quotes_take_no_more_queries(planner_client, event, compare):
    await add_quote(planner_client, event.id, selected=True)
    with count_queries() as few:
        await compare()
        await price(planner_client, event)
    for _ in range(4):
        await add_quote(planner_client, event.id, selected=True)
    with count_queries() as many:
        await compare()
        await price(planner_client, event)
    assert len(many) == len(few)
