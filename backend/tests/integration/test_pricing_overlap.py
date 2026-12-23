"""Pricing requests that overlap. Each test uses separate connections and real commits."""

import asyncio
import uuid
from contextlib import asynccontextmanager
from decimal import Decimal

import pytest
from sqlalchemy import func, select, text, update

from app.models.client_quote import ClientQuote, PriceOverride
from app.models.event import Event
from tests.factories import completion_data, create_event

FIRST = {
    "charge_kind": "markup",
    "charge_value": "20.00",
    "overrides": {"venue": "1000.00", "catering": "2000.00"},
}
SECOND = {
    "charge_kind": "flat_fee",
    "charge_value": "50.00",
    "overrides": {"venue": "10.00", "catering": "20.00", "music": "30.00"},
}


def choices(price: dict) -> dict:
    """The planner's own numbers in a price reply, shaped like the body of a PUT."""
    overrides = {
        line["category"]: line["amount"] for line in price["lines"] if line["basis"] == "override"
    }
    return {name: price[name] for name in ("charge_kind", "charge_value")} | {
        "overrides": overrides
    }


@pytest.fixture
async def event_url(real_planner) -> str:
    """An event whose saved price is FIRST."""
    url = f"/events/{(await create_event(real_planner))['id']}"
    (await real_planner.put(f"{url}/price", json=FIRST)).raise_for_status()
    return url


@pytest.fixture
def held_event(app, event_url):
    """Holds the event row, so that requests started inside the block pile up behind it."""

    @asynccontextmanager
    async def hold():
        event_id = uuid.UUID(event_url.rsplit("/", 1)[1])
        async with app.state.sessions() as holder:
            await holder.execute(select(Event.id).where(Event.id == event_id).with_for_update())
            yield
            await holder.commit()

    return hold


async def start(request) -> asyncio.Task:
    """Start a request and give it time to reach the lock."""
    task = asyncio.create_task(request)
    await asyncio.sleep(0.3)
    assert not task.done()
    return task


async def test_double_save_creates_two_versions(app, real_planner, event_url, held_event):
    url = f"{event_url}/client-quotes"
    async with held_event():
        tasks = [await start(real_planner.post(url)) for _ in range(2)]
    replies = await asyncio.gather(*tasks)

    assert [r.status_code for r in replies] == [201, 201]
    assert sorted(r.json()["version"] for r in replies) == [1, 2]
    async with app.state.sessions() as session:
        event_id = uuid.UUID(event_url.rsplit("/", 1)[1])
        query = select(func.count()).select_from(ClientQuote)
        assert await session.scalar(query.where(ClientQuote.event_id == event_id)) == 2


async def test_two_price_saves_never_mix(real_planner, event_url, held_event):
    url = f"{event_url}/price"
    async with held_event():
        tasks = [await start(real_planner.put(url, json=body)) for body in (FIRST, SECOND)]
    replies = await asyncio.gather(*tasks)

    assert [r.status_code for r in replies] == [200, 200]
    assert [choices(r.json()) for r in replies] == [FIRST, SECOND]
    # The one that waited longest saved last, and nothing of the other is left.
    assert choices((await real_planner.get(url)).json()) == SECOND


async def test_price_saved_just_before_completion(real_planner, event_url, held_event):
    async with held_event():
        price = await start(real_planner.put(f"{event_url}/price", json=SECOND))
        # The price adds music to the event, so finishing it needs that cost too.
        costs = {"venue": "3000", "catering": "4500", "music": "100"}
        body = completion_data(costs=costs)
        done = await start(real_planner.post(f"{event_url}/complete", json=body))
    assert [r.status_code for r in await asyncio.gather(price, done)] == [200, 200]
    saved = (await real_planner.get(event_url)).json()
    assert (saved["stage"], saved["charge_kind"]) == ("completed", "flat_fee")


async def test_price_saved_just_after_completion_is_refused(real_planner, event_url, held_event):
    async with held_event():
        done = await start(real_planner.post(f"{event_url}/complete", json=completion_data()))
        price = await start(real_planner.put(f"{event_url}/price", json=SECOND))
    done, price = await asyncio.gather(done, price)
    assert (done.status_code, price.status_code) == (200, 409)
    assert price.json()["error"]["code"] == "event_closed"
    assert choices((await real_planner.get(f"{event_url}/price")).json()) == FIRST


@pytest.mark.parametrize("method,path", [("PUT", "/price"), ("POST", "/client-quotes")])
async def test_waiting_save_uses_the_newest_settings(
    real_planner, event_url, held_event, method, path
):
    body = FIRST if method == "PUT" else None
    async with held_event():
        task = await start(real_planner.request(method, f"{event_url}{path}", json=body))
        settings = {"client_tax_rate": "10", "business_name": "Renamed"}
        (await real_planner.patch("/workspaces/me", json=settings)).raise_for_status()
    saved = (await task).json()
    if method == "POST":
        assert saved["snapshot"]["business_name"] == "Renamed"
        saved = saved["snapshot"]["price"]
    assert (saved["tax"], saved["total"]) == ("360.00", "3960.00")


async def test_reading_a_price_never_mixes_two_saves(app, real_planner, event_url):
    event_id = uuid.UUID(event_url.rsplit("/", 1)[1])
    async with app.state.sessions() as writer:
        # Locking the table stops the reader exactly where it needs the overrides.
        await writer.execute(text("LOCK TABLE price_overrides IN ACCESS EXCLUSIVE MODE"))
        reading = await start(real_planner.get(f"{event_url}/price"))
        charge = {"charge_kind": "flat_fee", "charge_value": 50}
        await writer.execute(update(Event).where(Event.id == event_id).values(**charge))
        amounts = update(PriceOverride).where(PriceOverride.event_id == event_id)
        await writer.execute(amounts.values(amount=Decimal("7")))
        await writer.commit()
    after = SECOND | {"overrides": {"venue": "7.00", "catering": "7.00"}}
    assert choices((await reading).json()) in (FIRST, after)
