"""The events screen: active events by date, and what each one needs next."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import update

from app.models.event import EventTask
from tests.factories import completion_data, count_queries, create_event

TODAY = date(2026, 12, 24)
URL = f"/events/overview?today={TODAY}"


@pytest.fixture(autouse=True)
def fixed_day(monkeypatch):
    monkeypatch.setattr("app.schemas.overview.utc_today", lambda: TODAY)


def day(offset: int) -> str:
    return str(TODAY + timedelta(days=offset))


async def read(client, url=URL) -> list[dict]:
    response = await client.get(url)
    assert response.status_code == 200, response.text
    return response.json()["items"]


async def add_task(client, event_id, title, due=None, **changes) -> dict:
    body = {"title": title, "due_date": None if due is None else day(due)} | changes
    response = await client.post(f"/events/{event_id}/tasks", json=body)
    response.raise_for_status()
    return response.json()


async def finish(client, task_id) -> None:
    (await client.patch(f"/tasks/{task_id}", json={"done": True})).raise_for_status()


async def test_item_holds_the_event_and_its_summary(planner_client, event):
    late = await add_task(planner_client, event.id, "Send headcount", -2)
    await add_task(planner_client, event.id, "Tasting", 4)
    await add_task(planner_client, event.id, "Pay florist", 4)
    amounts = {"charge_kind": "markup", "charge_value": "0"}
    for venue in ("10", "20"):
        body = amounts | {"overrides": {"venue": venue, "catering": "0"}}
        (await planner_client.put(f"/events/{event.id}/price", json=body)).raise_for_status()
        (await planner_client.post(f"/events/{event.id}/client-quotes")).raise_for_status()

    saved = (await planner_client.get(f"/events/{event.id}")).json()
    # Only the event's own page asks for costs.
    del saved["cost_categories"]
    assert await read(planner_client) == [
        saved
        | {
            "needs_attention": True,
            "next_task": {"id": late["id"], "title": "Send headcount", "due_date": day(-2)},
            # One entry per day, however many tasks are due on it.
            "open_task_dates": [day(-2), day(4)],
            "late_count": 1,
            "latest_quote_total": "20.00",
        }
    ]


async def test_active_events_by_date_in_pages(planner_client, other_planner_client):
    await create_event(other_planner_client)
    for offset in (30, -3, 10, 10, 10, 20):
        await create_event(planner_client, event_date=day(offset))
    cancelled = await create_event(planner_client, event_date=day(1))
    await planner_client.post(f"/events/{cancelled['id']}/stage", json={"stage": "cancelled"})
    completed = await create_event(planner_client, event_date=day(2))
    url = f"/events/{completed['id']}/complete"
    (await planner_client.post(url, json=completion_data())).raise_for_status()

    seen, url = [], f"{URL}&limit=2"
    while url:
        page = (await planner_client.get(url)).json()
        seen += [(item["event_date"], uuid.UUID(item["id"])) for item in page["items"]]
        cursor = page["next_cursor"]
        url = f"{URL}&limit=2&cursor={cursor}" if cursor else None
    assert [when for when, _ in seen] == [day(offset) for offset in (-3, 10, 10, 10, 20, 30)]
    assert seen == sorted(set(seen))


@pytest.mark.parametrize(
    "event_day,task_day,attention,late",
    [
        (50, None, False, 0),
        (50, 1, False, 0),
        (50, 0, True, 0),
        (50, -1, True, 1),
        (0, None, False, 0),
        (-1, None, True, 0),
    ],
)
async def test_what_needs_attention(planner_client, event_day, task_day, attention, late):
    created = await create_event(planner_client, event_date=day(event_day))
    if task_day is not None:
        await add_task(planner_client, created["id"], "Call", task_day)
    [item] = await read(planner_client)
    assert (item["needs_attention"], item["late_count"]) == (attention, late)


async def test_finished_tasks_do_not_count(planner_client, event):
    task = await add_task(planner_client, event.id, "Call", -5)
    await finish(planner_client, task["id"])
    [item] = await read(planner_client)
    assert (item["needs_attention"], item["late_count"], item["open_task_dates"]) == (False, 0, [])
    assert item["next_task"]["title"] == "Confirm date and guest count"


async def test_next_task_without_dates_comes_from_the_current_stage(planner_client, event):
    url = f"/events/{event.id}/stage"
    (await planner_client.post(url, json={"stage": "booked"})).raise_for_status()
    titles = []
    for _ in range(3):
        [item] = await read(planner_client)
        titles.append(item["next_task"] and item["next_task"]["title"])
        if item["next_task"]:
            assert item["next_task"]["due_date"] is None
            await finish(planner_client, item["next_task"]["id"])
    # Unfinished tasks of the other stages are not offered.
    assert titles == ["Sign client contract", "Pay vendor deposits", None]


async def test_a_dated_task_of_any_stage_comes_first(planner_client, event):
    await add_task(planner_client, event.id, "Later", 9)
    await add_task(planner_client, event.id, "Sooner", 8, stage="planning")
    [item] = await read(planner_client)
    assert item["next_task"]["title"] == "Sooner"


@pytest.mark.parametrize("first", ["Call", "Pay"])
async def test_the_older_of_two_tasks_due_on_the_same_day_is_next(
    planner_client, session, event, first
):
    for title in ("Call", "Pay"):
        task = await add_task(planner_client, event.id, title, 3)
        # Creation time decides, whichever row was stored first.
        created = datetime(2026, 1, 1 if title == first else 2, tzinfo=UTC)
        mine = update(EventTask).where(EventTask.id == uuid.UUID(task["id"]))
        await session.execute(mine.values(created_at=created))
    await session.commit()
    [item] = await read(planner_client)
    assert item["next_task"]["title"] == first


async def test_only_the_needed_task_columns_are_read(planner_client, event):
    with count_queries() as statements:
        await read(planner_client)
    [query] = [text for text in statements if "FROM event_tasks" in text]
    columns = query.split("FROM")[0]
    assert "event_tasks.due_date" in columns
    for unused in ("workspace_id", "done", "created_at"):
        assert f"event_tasks.{unused}" not in columns


async def test_event_without_a_quote(planner_client, event):
    [item] = await read(planner_client)
    assert item["latest_quote_total"] is None


@pytest.mark.parametrize("offset,status", [(-2, 422), (-1, 200), (0, 200), (1, 200), (2, 422)])
async def test_today_stays_within_a_day_of_utc(planner_client, offset, status):
    r = await planner_client.get(f"/events/overview?today={day(offset)}")
    assert r.status_code == status


@pytest.mark.parametrize("query", ["", "?today=soon", "?today=1798070400"])
async def test_today_must_be_a_date(planner_client, query):
    r = await planner_client.get(f"/events/overview{query}")
    assert (r.status_code, r.json()["error"]["code"]) == (422, "validation_error")


async def test_the_browsers_day_decides_what_is_late(planner_client, event):
    await add_task(planner_client, event.id, "Call", 0)
    [item] = await read(planner_client, f"/events/overview?today={day(1)}")
    assert item["late_count"] == 1


@pytest.mark.parametrize("query,status", [("cursor=damaged", 400), ("limit=101", 422)])
async def test_bad_page_request(planner_client, query, status):
    assert (await planner_client.get(f"{URL}&{query}")).status_code == status


async def test_overview_does_not_query_per_event(planner_client):
    counts = []
    for extra in (2, 10):
        for _ in range(extra):
            created = await create_event(planner_client)
            await add_task(planner_client, created["id"], "Call", 1)
        with count_queries() as statements:
            await read(planner_client)
        counts.append(len(statements))
    assert counts[0] == counts[1] > 0
