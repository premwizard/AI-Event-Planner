import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import update

from app.models.event import Event
from tests.factories import count_queries, create_event, event_data


async def test_new_event(planner_client, event_body):
    r = await planner_client.post("/events", json=event_body | {"name": "  Sangeet  "})
    assert r.status_code == 201
    body = r.json()
    assert (body["name"], body["client_name"], body["stage"]) == ("Sangeet", "Meera", "inquiry")
    assert body["needed_categories"] == ["venue", "catering"]
    assert (body["charged_amount"], body["costs"]) == (None, {})
    assert "workspace_id" not in body


async def test_charge_copies_the_workspace_defaults(planner_client):
    flat = {"charge_kind": "flat_fee", "charge_value": "5000"}
    await planner_client.patch("/workspaces/me", json=flat)
    created = await create_event(planner_client)
    assert (created["charge_kind"], created["charge_value"]) == ("flat_fee", "5000.00")
    # Later changes to the defaults leave existing events alone.
    await planner_client.patch("/workspaces/me", json={"charge_value": "1"})
    saved = (await planner_client.get(f"/events/{created['id']}")).json()
    assert saved == created


@pytest.mark.parametrize(
    "changes",
    [
        {"guest_count": 0},
        {"guest_count": -5},
        {"guest_count": 1_000_001},
        {"name": "  "},
        {"name": "a" * 201},
        {"client_name": ""},
        {"client_name": "a\u0000b"},
        {"event_type": "party"},
        {"event_date": "soon"},
        {"needed_categories": []},
        {"needed_categories": ["venue", "venue"]},
        {"needed_categories": ["magic"]},
        {"stage": "completed"},
        {"charged_amount": "5"},
    ],
)
async def test_bad_new_event_is_422(planner_client, changes):
    r = await planner_client.post("/events", json=event_data() | changes)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"


async def test_events_need_a_workspace(new_user_client):
    r = await new_user_client.get("/events")
    assert (r.status_code, r.json()["error"]["code"]) == (404, "workspace_required")


async def test_unknown_event_is_404(planner_client):
    r = await planner_client.get(f"/events/{uuid.uuid4()}")
    assert (r.status_code, r.json()["error"]["code"]) == (404, "event_not_found")


@pytest.mark.parametrize("cursor", ["damaged", ""])
async def test_bad_cursor_is_400(planner_client, cursor):
    assert (await planner_client.get(f"/events?cursor={cursor}")).status_code == 400


@pytest.mark.parametrize("limit", [0, 101])
async def test_limit_is_bounded(planner_client, limit):
    assert (await planner_client.get(f"/events?limit={limit}")).status_code == 422


async def test_pages_have_no_gaps_or_repeats(planner_client, thirty_events):
    first = (await planner_client.get("/events")).json()
    second = (await planner_client.get(f"/events?cursor={first['next_cursor']}")).json()
    ids = [e["id"] for e in first["items"] + second["items"]]
    assert (len(first["items"]), len(ids), len(set(ids))) == (25, 30, 30)
    assert first["items"][0]["name"] == "Event 29"
    assert second["next_cursor"] is None


async def test_equal_creation_times_are_ordered_by_id(planner_client, session):
    created = [(await create_event(planner_client))["id"] for _ in range(4)]
    same = datetime(2026, 1, 1, tzinfo=UTC)
    await session.execute(update(Event).where(Event.id.in_(created)).values(created_at=same))
    await session.commit()

    seen, url = [], "/events?limit=1"
    while url:
        page = (await planner_client.get(url)).json()
        seen += [e["id"] for e in page["items"]]
        cursor = page["next_cursor"]
        url = f"/events?limit=1&cursor={cursor}" if cursor else None
    assert seen == sorted(created, key=uuid.UUID, reverse=True)


async def test_full_last_page_has_no_cursor(planner_client):
    await create_event(planner_client)
    page = (await planner_client.get("/events?limit=1")).json()
    assert (len(page["items"]), page["next_cursor"]) == (1, None)


async def test_list_can_be_filtered_by_stage(planner_client):
    booked = await create_event(planner_client)
    await create_event(planner_client)
    await planner_client.post(f"/events/{booked['id']}/stage", json={"stage": "booked"})
    page = (await planner_client.get("/events?stage=booked")).json()
    assert [e["id"] for e in page["items"]] == [booked["id"]]
    assert (await planner_client.get("/events?stage=lost")).status_code == 422


async def test_listing_does_not_query_per_event(planner_client):
    counts = []
    for extra in (5, 20):
        for _ in range(extra):
            await create_event(planner_client)
        with count_queries() as statements:
            await planner_client.get("/events")
        counts.append(len(statements))
    assert counts[0] == counts[1] > 0


async def test_patch_changes_only_what_is_sent(planner_client, event):
    changes = {"guest_count": 200, "needed_categories": ["decor"]}
    r = await planner_client.patch(f"/events/{event.id}", json=changes)
    assert r.status_code == 200
    saved = (await planner_client.get(f"/events/{event.id}")).json()
    assert saved == r.json()
    assert (saved["guest_count"], saved["needed_categories"]) == (200, ["decor"])
    assert (saved["name"], saved["stage"]) == ("Meera and Ravi", "inquiry")


@pytest.mark.parametrize(
    "changes",
    [
        {"stage": "booked"},
        {"name": None},
        {"guest_count": 0},
        {"needed_categories": []},
        {"charged_amount": "10"},
        {"charge_value": "-1"},
        {"charge_value": "1000.01"},
    ],
)
async def test_bad_patch_is_422(planner_client, event, changes):
    r = await planner_client.patch(f"/events/{event.id}", json=changes)
    assert r.status_code == 422


async def test_patched_charge_is_checked_against_the_saved_half(planner_client, event):
    url = f"/events/{event.id}"
    flat = {"charge_kind": "flat_fee", "charge_value": "5000"}
    assert (await planner_client.patch(url, json=flat)).status_code == 200
    r = await planner_client.patch(url, json={"charge_kind": "percent_fee"})
    assert r.status_code == 422
    r = await planner_client.patch(url, json={"charge_value": "7000"})
    assert (r.json()["charge_kind"], r.json()["charge_value"]) == ("flat_fee", "7000.00")
