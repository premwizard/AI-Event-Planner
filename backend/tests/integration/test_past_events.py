"""Past events: typed in one at a time, imported from a file, or completed in the app."""

from datetime import date
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import func, select, text

from app.core.errors import AppError
from app.core.pagination import decode_date_cursor, encode_date_cursor
from app.models.event import EventCost, EventTask
from app.services import past_events
from app.services.csv_import import MAX_BYTES
from tests.factories import completion_data, count_queries, create_event
from tests.unit.csv_helpers import GOOD, HEADER, csv_bytes

BODY = {
    "name": "Rao",
    "event_type": "wedding",
    "event_date": "2025-02-10",
    "guest_count": 150,
    "charged_amount": "14500",
    "costs": {"catering": "6300.5", "venue": "4200"},
}


async def add(client, **changes) -> dict:
    response = await client.post("/past-events", json=BODY | changes)
    assert response.status_code == 201, response.text
    return response.json()


async def upload(client, data: bytes, filename="events.csv", content_type="text/csv"):
    return await client.post("/past-events/import", files={"file": (filename, data, content_type)})


async def listed(client, query: str = "") -> dict:
    response = await client.get(f"/past-events{query}")
    assert response.status_code == 200, response.text
    return response.json()


async def test_create_saves_a_completed_event_with_default_charge(planner_client):
    created = await add(planner_client)
    assert created == BODY | {
        "id": created["id"],
        "charged_amount": "14500.00",
        "costs": {"catering": "6300.50", "venue": "4200.00"},
    }
    event = (await planner_client.get(f"/events/{created['id']}")).json()
    assert (event["stage"], event["client_name"]) == ("completed", "")
    assert event["needed_categories"] == ["venue", "catering"]
    assert (event["charge_kind"], event["charge_value"]) == ("markup", "20.00")


async def test_past_events_get_no_tasks(planner_client, session):
    await add(planner_client, name="Sen")
    assert (await upload(planner_client, csv_bytes(GOOD))).json()["imported"] == 1
    assert await session.scalar(select(func.count()).select_from(EventTask)) == 0


async def test_charged_amount_is_optional(planner_client):
    assert (await add(planner_client, charged_amount=None))["charged_amount"] is None


@pytest.mark.parametrize(
    "change,field,message",
    [
        ({"event_date": "10/02/2025"}, "body.event_date", "Enter a real date as YYYY-MM-DD"),
        ({"event_date": "2099-01-01"}, "body.event_date", "cannot be in the future"),
        ({"guest_count": 0}, "body.guest_count", "Guest count must be a whole number"),
        ({"guest_count": 1_000_001}, "body.guest_count", "cannot be more than 1,000,000"),
        ({"name": "  "}, "body.name", "Enter an event name"),
        ({"event_type": "party"}, "body.event_type", "wedding, corporate, birthday or other"),
        ({"charged_amount": "-1"}, "body.charged_amount", "Enter an amount from 0"),
        ({"costs": {}}, "body.costs", "Add at least one cost"),
        ({"costs": {"venue": "1.005"}}, "body.costs.venue", "at most two decimals"),
        ({"costs": {"flowers": "1"}}, "body.costs.flowers.[key]", "Cost category must be"),
    ],
)
async def test_create_errors_are_plain_sentences(planner_client, change, field, message):
    response = await planner_client.post("/past-events", json=BODY | change)
    error = response.json()["error"]
    assert (response.status_code, error["code"]) == (422, "validation_error")
    assert [item["field"] for item in error["details"]] == [field]
    assert message in error["details"][0]["message"]
    assert (await listed(planner_client))["items"] == []


@pytest.mark.parametrize("content", [b"{not json", b"[1]", b""])
async def test_body_that_is_not_an_object(planner_client, content):
    headers = {"Content-Type": "application/json"}
    response = await planner_client.post("/past-events", content=content, headers=headers)
    assert response.status_code == 422
    message = response.json()["error"]["details"][0]["message"]
    assert message == "Send the event as a JSON object."


async def test_import_returns_and_saves_every_row(planner_client):
    data = csv_bytes(GOOD, 'Sen,birthday,2025-03-01,40,,,"1,200",,,500,\n')
    response = await upload(planner_client, data)
    assert response.status_code == 201
    body = response.json()
    assert body["imported"] == 2
    assert [event["name"] for event in body["events"]] == ["Rao", "Sen"]
    assert body["events"][1]["costs"] == {"catering": "1200.00", "music": "500.00"}
    assert (await listed(planner_client))["items"] == body["events"][::-1]


async def test_import_ignores_file_name_and_content_type(planner_client):
    response = await upload(planner_client, csv_bytes(GOOD), "photo.png", "image/png")
    assert (response.status_code, response.json()["imported"]) == (201, 1)
    response = await upload(planner_client, b"\x89PNG\x00\xff", "events.csv", "text/csv")
    assert (response.status_code, response.json()["error"]["code"]) == (422, "invalid_csv")


async def test_one_bad_row_saves_nothing(planner_client):
    data = csv_bytes(GOOD, "Sen,wedding,2025-02-10,0,,1,,,,,\n")
    response = await upload(planner_client, data)
    error = response.json()["error"]
    assert (response.status_code, error["details"][0]["row"]) == (422, 3)
    assert (await listed(planner_client))["items"] == []


async def test_failure_while_saving_costs_saves_nothing(planner_client, monkeypatch):
    # An amount the column cannot hold fails after the events have been inserted.
    def too_big(category, amount):
        return EventCost(category=category, amount=Decimal("1e11"))

    monkeypatch.setattr(past_events, "EventCost", too_big)
    with count_queries() as statements:
        response = await upload(planner_client, csv_bytes(GOOD, GOOD))
    assert response.status_code == 500
    assert any(text.startswith("INSERT INTO events ") for text in statements)
    assert (await listed(planner_client))["items"] == []


async def test_list_query_has_an_index(session):
    query = text("SELECT indexdef FROM pg_indexes WHERE indexname = :name")
    name = "ix_events_workspace_id_stage_event_date_id"
    definition = await session.scalar(query, {"name": name})
    assert definition.endswith("(workspace_id, stage, event_date, id)")


async def test_file_over_the_limit_is_413(planner_client):
    data = HEADER.encode() + b"x" * MAX_BYTES
    response = await upload(planner_client, data)
    assert (response.status_code, response.json()["error"]["code"]) == (413, "file_too_large")


@pytest.mark.parametrize(
    "request_parts", [{}, {"data": {"file": "text"}}, {"files": {"other": ("a.csv", b"a")}}]
)
async def test_missing_file_is_explained(planner_client, request_parts):
    response = await planner_client.post("/past-events/import", **request_parts)
    assert response.status_code == 422
    assert response.json()["error"]["details"] == [
        {"field": "body.file", "message": "Attach the CSV file in a field named file."}
    ]


async def test_import_uses_bulk_inserts(planner_client):
    rows = [GOOD.replace("Rao", f"Rao {number}") for number in range(50)]
    with count_queries() as statements:
        response = await upload(planner_client, csv_bytes(*rows))
    assert response.json()["imported"] == 50
    inserts = [text for text in statements if text.startswith("INSERT")]
    assert len(inserts) == 2


async def test_list_has_only_completed_events_newest_date_first(planner_client):
    await create_event(planner_client, name="Still open")
    done = await create_event(planner_client, name="Done here", event_date="2025-06-01")
    url = f"/events/{done['id']}/complete"
    (await planner_client.post(url, json=completion_data())).raise_for_status()
    await add(planner_client, name="Older", event_date="2024-01-01")
    await add(planner_client, name="Newer", event_date="2025-12-01")

    items = (await listed(planner_client))["items"]
    assert [item["name"] for item in items] == ["Newer", "Done here", "Older"]
    assert items[1]["costs"] == {"venue": "3000.00", "catering": "4500.50"}


async def test_cursor_walks_every_event_once(planner_client):
    # Shared dates make the id decide the order, including across a page boundary.
    days = ["2025-01-01", "2025-02-01", "2025-02-01", "2025-02-01", "2025-03-01"]
    ids = [(await add(planner_client, event_date=day))["id"] for day in days]

    seen, query = [], "?limit=2"
    while query:
        page = await listed(planner_client, query)
        seen += [(item["event_date"], item["id"]) for item in page["items"]]
        cursor = page["next_cursor"]
        query = f"?limit=2&cursor={cursor}" if cursor else None
    assert seen == sorted(zip(days, ids, strict=True), reverse=True)


async def test_list_query_count_does_not_grow(planner_client):
    await add(planner_client)
    with count_queries() as one:
        await listed(planner_client)
    for _ in range(5):
        await add(planner_client)
    with count_queries() as six:
        await listed(planner_client)
    assert len(one) == len(six)


async def test_workspaces_do_not_see_each_others_past_events(planner_client, other_planner_client):
    await add(other_planner_client)
    await add(other_planner_client)
    cursor = (await listed(other_planner_client, "?limit=1"))["next_cursor"]
    assert await listed(planner_client) == {"items": [], "next_cursor": None}
    assert await listed(planner_client, f"?cursor={cursor}") == {"items": [], "next_cursor": None}


async def test_bad_list_parameters(planner_client):
    response = await planner_client.get("/past-events?cursor=nonsense")
    assert (response.status_code, response.json()["error"]["code"]) == (400, "invalid_cursor")
    assert (await planner_client.get("/past-events?limit=101")).status_code == 422


@pytest.mark.parametrize("method,path", [("GET", ""), ("POST", ""), ("POST", "/import")])
async def test_login_is_required(client, method, path):
    body = {"files": {"file": ("a.csv", b"a")}} if path else {"json": BODY}
    response = await client.request(method, f"/past-events{path}", **body)
    assert response.status_code == 401


def test_date_cursor_round_trip():
    position = (date(2025, 2, 1), uuid4())
    assert decode_date_cursor(encode_date_cursor(*position)) == position
    with pytest.raises(AppError):
        decode_date_cursor("bm9uc2Vuc2U")


async def test_a_long_list_is_sent_compressed(planner_client):
    for number in range(12):
        await add(planner_client, name=f"Event {number}")
    r = await planner_client.get("/past-events")
    assert (r.headers["content-encoding"], len(r.json()["items"])) == ("gzip", 12)
