"""Warnings that two chosen vendors may be paid for the same thing."""

import pytest

from tests.quote_helpers import add_quote, line


@pytest.fixture
def warnings(planner_client, event):
    """The two warnings of the comparison for one category."""

    async def read(category="venue"):
        path = f"/events/{event.id}/quote-comparison?category={category}"
        body = (await planner_client.get(path)).json()
        return body["paid_twice"], body["may_overlap"]

    return read


async def choose(client, quote, selected=True) -> dict:
    path = f"/vendor-quotes/{quote['id']}/selected"
    return (await client.put(path, json={"selected": selected})).json()


@pytest.mark.parametrize(
    "category,first,second,expected",
    [
        ("venue", "other", "other", ([], ["other"])),
        ("venue", "hire", "other", ([], ["hire", "other"])),
        ("venue", "other", "hire", ([], ["hire", "other"])),
        ("other", "other", "other", ([], ["other"])),
        ("venue", "hire", "furniture", ([], [])),
        ("venue", "hire", "hire", (["hire"], [])),
        ("venue", "delivery", "delivery", ([], [])),
        ("venue", "delivery", "other", ([], [])),
    ],
)
async def test_two_vendors_in_one_category(
    planner_client, event, warnings, category, first, second, expected
):
    await add_quote(planner_client, event.id, line("1000", category, first), selected=True)
    assert await warnings(category) == ([], [])
    await add_quote(planner_client, event.id, line("1000", category, second), selected=True)
    assert await warnings(category) == expected


async def test_unchosen_vendors_and_other_categories_do_not_warn(planner_client, event, warnings):
    await add_quote(planner_client, event.id, line("1", "venue", "other"), selected=True)
    await add_quote(planner_client, event.id, line("1", "venue", "other"))
    await add_quote(planner_client, event.id, line("1", "decor", "other"), selected=True)
    assert await warnings() == ([], [])


async def test_a_discount_is_not_something_paid_twice(planner_client, event, warnings):
    discounted = [line("1000", "venue", "hire"), line("-100", "venue", "other")]
    await add_quote(planner_client, event.id, *discounted, selected=True)
    await add_quote(planner_client, event.id, line("50", "venue", "furniture"), selected=True)
    assert await warnings() == ([], [])


async def test_only_what_the_other_vendor_may_cover_is_named(planner_client, event, warnings):
    first = [line("1000", "venue", "hire"), line("100", "venue", "other")]
    await add_quote(planner_client, event.id, *first, selected=True)
    second = [line("50", "venue", "furniture"), line("900", "venue", "hire")]
    await add_quote(planner_client, event.id, *second, selected=True)
    assert await warnings() == (["hire"], ["furniture", "other"])


async def test_the_reply_to_choosing_warns_like_the_comparison(planner_client, event, warnings):
    package = [line("1000", "venue", "other"), line("500"), line("20", "decor", "flowers")]
    first = await add_quote(planner_client, event.id, *package)
    second = await add_quote(planner_client, event.id, line("900", "venue", "hire"), line("600"))
    reply = await choose(planner_client, first)
    assert (reply["paid_twice"], reply["may_overlap"]) == ([], [])
    reply = await choose(planner_client, second)
    # All categories of this quote together.
    assert (reply["paid_twice"], reply["may_overlap"]) == (["food"], ["hire", "other"])
    assert await warnings("venue") == ([], ["hire", "other"])
    assert await warnings("catering") == (["food"], [])
    # The rest of the reply is the quote as before.
    quote = (await planner_client.get(f"/vendor-quotes/{second['id']}")).json()
    assert {name: reply[name] for name in quote} == quote
    reply = await choose(planner_client, second, False)
    assert (reply["paid_twice"], reply["may_overlap"]) == ([], [])
