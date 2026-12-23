"""Saving a quote only at the price the planner was looking at."""

import pytest

from tests.integration.test_client_quotes import set_price


@pytest.fixture
async def quotes_url(planner_client, event) -> str:
    """An event priced at 3600.00."""
    await set_price(planner_client, event.id)
    return f"/events/{event.id}/client-quotes"


@pytest.mark.parametrize("body", [{"expected_total": "3600.00"}, {"expected_total": 3600}, {}])
async def test_the_expected_price_is_saved(planner_client, quotes_url, body):
    r = await planner_client.post(quotes_url, json=body)
    assert (r.status_code, r.json()["total"]) == (201, "3600.00")


async def test_a_changed_price_is_not_saved(planner_client, quotes_url):
    # Another tab changes the tax between reading the price and saving it.
    await planner_client.patch("/workspaces/me", json={"client_tax_rate": "10"})
    r = await planner_client.post(quotes_url, json={"expected_total": "3600.00"})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "price_changed")
    assert (await planner_client.get(quotes_url)).json()["items"] == []
    # Without an expected total the current price is saved, as before.
    assert (await planner_client.post(quotes_url)).json()["total"] == "3960.00"


async def test_a_missing_amount_is_reported_before_a_changed_price(planner_client, event):
    url = f"/events/{event.id}/client-quotes"
    r = await planner_client.post(url, json={"expected_total": "3600.00"})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "price_incomplete")


@pytest.mark.parametrize(
    "body",
    [
        {"expected_total": None},
        {"expected_total": "1.005"},
        {"expected_total": "-1"},
        {"total": "3600.00"},
    ],
)
async def test_bad_expected_total_is_422(planner_client, quotes_url, body):
    r = await planner_client.post(quotes_url, json=body)
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")
    assert (await planner_client.get(quotes_url)).json()["items"] == []
