"""A quote in another currency is kept and shown, but never added to the workspace's prices."""

import pytest

from tests.ai.fake_model import QUOTE_TEXT, FakeModel, found, reading
from tests.factories import add_past_event
from tests.quote_helpers import add_quote, line, quote_data, read_with, upload


def codes(quote) -> list[str]:
    return [problem["code"] for problem in quote["problems"]]


async def choose(client, quote, selected=True):
    return await client.put(f"/vendor-quotes/{quote['id']}/selected", json={"selected": selected})


async def test_a_foreign_quote_can_be_confirmed_but_not_chosen(planner_client, event):
    quote = await add_quote(planner_client, event.id, currency="USD")
    assert (quote["status"], quote["currency"], codes(quote)) == (
        "confirmed",
        "USD",
        ["other_currency"],
    )
    r = await choose(planner_client, quote)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "currency_differs")
    assert (await planner_client.get(f"/vendor-quotes/{quote['id']}")).json() == quote
    # Leaving it out of the price is always possible.
    assert (await choose(planner_client, quote, False)).status_code == 200


@pytest.mark.parametrize("currency", ["INR", "", None])
async def test_the_workspaces_own_currency_can_be_chosen(planner_client, event, currency):
    quote = await add_quote(planner_client, event.id, currency=currency)
    assert (quote["currency"], quote["problems"]) == ("INR", [])
    assert (await choose(planner_client, quote)).status_code == 200


async def test_a_quote_without_a_currency_is_in_the_workspaces_own(planner_client, event):
    assert (await add_quote(planner_client, event.id))["currency"] == "INR"


@pytest.mark.parametrize("currency", ["usd", "US", "DOLLAR", "12A", 5])
async def test_a_currency_is_checked_as_in_the_workspace(planner_client, event, currency):
    body = quote_data(currency=currency)
    r = await planner_client.post(f"/events/{event.id}/vendor-quotes", json=body)
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")


async def test_a_chosen_quote_cannot_move_to_another_currency(planner_client, event):
    quote = await add_quote(planner_client, event.id, selected=True)
    path = f"/vendor-quotes/{quote['id']}"
    before = (await planner_client.get(path)).json()
    r = await planner_client.put(path, json=quote_data(line("5"), currency="EUR"))
    assert (r.status_code, r.json()["error"]["code"]) == (409, "currency_differs")
    assert (await planner_client.get(path)).json() == before


async def test_an_older_caller_cannot_remove_the_currency_by_accident(planner_client, event):
    quote = await add_quote(planner_client, event.id, currency="USD")
    path = f"/vendor-quotes/{quote['id']}"
    kept = (await planner_client.put(path, json=quote_data(line("9")))).json()
    assert (kept["currency"], codes(kept)) == ("USD", ["other_currency"])
    # The planner converted the amounts and says so.
    cleared = (await planner_client.put(path, json=quote_data(line("750"), currency=""))).json()
    assert (cleared["currency"], cleared["problems"]) == ("INR", [])
    assert (await choose(planner_client, quote)).status_code == 200


async def read_quote(client, app, event, words: str, claim) -> dict:
    """Uploads a quote whose only hint of a currency is in these words."""
    text = f"Lakeside\nHall 5,000.00\nTotal 5,000.00\n{words}"
    document = (await upload(client, event.id, text)).json()
    answer = reading(currency=claim and found(claim, words))
    await read_with(app, FakeModel(answer), document["id"])
    [listed] = (await client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    return (await client.get(f"/vendor-quotes/{listed['id']}")).json()


@pytest.mark.parametrize(
    "words,claim",
    [
        ("Prices in USD", None),
        ("Prices in $", None),
        ("Prices in USD", "INR"),
        ("Prices in $", "INR"),
        ("Prices in Sri Lankan Rs", "INR"),
    ],
)
async def test_foreign_money_never_reaches_the_price_whatever_the_model_says(
    planner_client, event, app, words, claim
):
    quote = await read_quote(planner_client, app, event, words, claim)
    assert "other_currency" in codes(quote)
    path = f"/vendor-quotes/{quote['id']}"
    confirmed = (await planner_client.put(path, json=quote_data())).json()
    assert (confirmed["status"], codes(confirmed)) == ("confirmed", ["other_currency"])
    r = await choose(planner_client, quote)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "currency_differs")


@pytest.mark.parametrize("currency", ["INR", "", None])
@pytest.mark.parametrize("words", ["Prices in USD", "Prices in $"])
async def test_one_answer_settles_what_was_read(planner_client, event, app, words, currency):
    quote = await read_quote(planner_client, app, event, words, None)
    path = f"/vendor-quotes/{quote['id']}"
    saved = (await planner_client.put(path, json=quote_data(currency=currency))).json()
    assert (saved["currency"], saved["problems"]) == ("INR", [])
    assert "currency" not in saved["sources"]
    assert (await choose(planner_client, quote)).status_code == 200


async def test_the_comparison_does_not_subtract_one_currency_from_another(
    planner_client, event, session
):
    await add_past_event(session, event.id)
    await add_quote(planner_client, event.id, line("5000"))
    await add_quote(planner_client, event.id, line("50"), currency="USD")
    path = f"/events/{event.id}/quote-comparison?category=catering"
    quotes = (await planner_client.get(path)).json()["quotes"]
    assert [(q["currency"], q["past_difference"]) for q in quotes] == [
        ("INR", "500.00"),
        ("USD", None),
    ]


@pytest.fixture
async def unclear(planner_client, event, app):
    """A quote whose prices are in "$", read but not settled."""
    text = QUOTE_TEXT.replace(", in INR", "") + "All prices in $."
    document = (await upload(planner_client, event.id, text)).json()
    answer = reading(currency=found("$", "All prices in $."))
    await read_with(app, FakeModel(answer), document["id"])
    [listed] = (await planner_client.get(f"/events/{event.id}/vendor-quotes")).json()["items"]
    return (await planner_client.get(f"/vendor-quotes/{listed['id']}")).json()


def currency_problems(quote) -> list[tuple]:
    return [
        (p["code"], p["message"], p["blocking"])
        for p in quote["problems"]
        if p["field"] == "currency"
    ]


UNCLEAR = "The quote's currency is not clear. Choose the currency its prices are in"


async def test_an_unclear_currency_is_asked_until_the_planner_settles_it(
    planner_client, event, session, unclear
):
    await add_past_event(session, event.id)
    assert currency_problems(unclear) == [("other_currency", UNCLEAR, False)]
    assert unclear["sources"]["currency"]["words"] == "All prices in $."
    path = f"/vendor-quotes/{unclear['id']}"
    # Confirming without a word about the currency does not settle it.
    confirmed = (await planner_client.put(path, json=quote_data())).json()
    assert (confirmed["status"], currency_problems(confirmed)) == (
        "confirmed",
        [("other_currency", UNCLEAR, False)],
    )
    r = await choose(planner_client, unclear)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "currency_differs")
    assert r.json()["error"]["message"] == UNCLEAR
    # What is not known to be in the same currency is not compared with the past.
    compared = f"/events/{event.id}/quote-comparison?category=catering"
    [column] = (await planner_client.get(compared)).json()["quotes"]
    assert (column["currency"], column["past_difference"]) == (None, None)
    await planner_client.put(path, json=quote_data(currency="INR"))
    [column] = (await planner_client.get(compared)).json()["quotes"]
    assert column["currency"] == "INR"
    assert column["past_difference"] is not None


@pytest.mark.parametrize("currency", ["INR", "", None])
async def test_saying_that_it_is_the_workspaces_own_settles_it(planner_client, unclear, currency):
    body = quote_data(currency=currency)
    saved = (await planner_client.put(f"/vendor-quotes/{unclear['id']}", json=body)).json()
    assert (saved["currency"], currency_problems(saved)) == ("INR", [])
    assert "currency" not in saved["sources"]
    assert (await choose(planner_client, unclear)).status_code == 200


async def test_saying_that_it_is_another_currency_settles_it_too(planner_client, unclear):
    body = quote_data(currency="USD")
    saved = (await planner_client.put(f"/vendor-quotes/{unclear['id']}", json=body)).json()
    message = "This quote is in USD, and your prices are in INR"
    assert currency_problems(saved) == [("other_currency", message, False)]
    assert (await choose(planner_client, unclear)).status_code == 409
