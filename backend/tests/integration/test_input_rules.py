"""What every endpoint refuses before anything is saved."""

import pytest

from tests.factories import create_event, event_data
from tests.unit.csv_helpers import GOOD, csv_bytes

PAST = {
    "name": "Rao",
    "event_type": "wedding",
    "event_date": "2025-02-10",
    "guest_count": 150,
    "costs": {"venue": "4200"},
}

NOT_A_DAY = [0, 1699920000, 1.5, True, "1699920000", "2027-03-20T00:00:00", "2027-02-30", "soon"]
OUTSIDE_THE_YEARS = ["1999-12-31", "2101-01-01", "0001-01-01"]


def details(response) -> list[dict]:
    assert response.status_code == 422, response.text
    return response.json()["error"]["details"]


@pytest.mark.parametrize("value", NOT_A_DAY + OUTSIDE_THE_YEARS)
async def test_event_dates_are_strict(planner_client, event, value):
    created = await planner_client.post("/events", json=event_data(event_date=value))
    changed = await planner_client.patch(f"/events/{event.id}", json={"event_date": value})
    for response in (created, changed):
        assert [item["field"] for item in details(response)] == ["body.event_date"]


@pytest.mark.parametrize("value", NOT_A_DAY + OUTSIDE_THE_YEARS)
async def test_due_dates_are_strict(planner_client, event, value):
    url = f"/events/{event.id}/tasks"
    created = await planner_client.post(url, json={"title": "Tent", "due_date": value})
    first = (await planner_client.get(url)).json()["items"][0]
    changed = await planner_client.patch(f"/tasks/{first['id']}", json={"due_date": value})
    for response in (created, changed):
        assert [item["field"] for item in details(response)] == ["body.due_date"]


@pytest.mark.parametrize("day", ["2000-01-01", "2100-12-31"])
async def test_first_and_last_supported_days(planner_client, day):
    event = await create_event(planner_client, event_date=day)
    body = {"title": "Tent", "due_date": day}
    task = await planner_client.post(f"/events/{event['id']}/tasks", json=body)
    assert (event["event_date"], task.json()["due_date"]) == (day, day)


async def test_old_past_events_are_refused_in_plain_words(planner_client):
    typed = await planner_client.post("/past-events", json=PAST | {"event_date": "1999-12-31"})
    data = csv_bytes(GOOD.replace("2025-02-10", "1999-12-31"))
    imported = await planner_client.post("/past-events/import", files={"file": ("a.csv", data)})
    for response in (typed, imported):
        assert details(response)[0]["message"] == "Use a date between the years 2000 and 2100."


@pytest.mark.parametrize("value", [True, False])
async def test_guest_count_is_never_true_or_false(planner_client, event, value):
    created = await planner_client.post("/events", json=event_data(guest_count=value))
    changed = await planner_client.patch(f"/events/{event.id}", json={"guest_count": value})
    for response in (created, changed):
        assert [item["field"] for item in details(response)] == ["body.guest_count"]


@pytest.mark.parametrize("value", [None, 0, 1, "true", "yes"])
async def test_done_is_only_true_or_false(planner_client, event, value):
    url = f"/events/{event.id}/tasks"
    first = (await planner_client.get(url)).json()["items"][0]
    response = await planner_client.patch(f"/tasks/{first['id']}", json={"done": value})
    assert [item["field"] for item in details(response)] == ["body.done"]


# The last three names collide with words the error wording treats specially.
@pytest.mark.parametrize("name", ["client_name", "costs.venue", "file", "[key]", "charged"])
async def test_unknown_past_event_field_is_refused(planner_client, name):
    response = await planner_client.post("/past-events", json=PAST | {name: "x"})
    assert details(response) == [
        {"field": f"body.{name}", "message": "This field is not one we recognise. Remove it."}
    ]


@pytest.mark.parametrize(
    "parts",
    [
        [("file", ("a.csv", csv_bytes(GOOD))), ("file", ("b.csv", csv_bytes(GOOD)))],
        [("file", (None, "text")), ("file", ("b.csv", csv_bytes(GOOD)))],
    ],
)
async def test_import_takes_only_one_file_part(planner_client, parts):
    response = await planner_client.post("/past-events/import", files=parts)
    assert details(response) == [{"field": "body.file", "message": "Attach only one CSV file."}]
    assert (await planner_client.get("/past-events")).json()["items"] == []


async def test_name_errors_suit_any_kind_of_name(planner_client, event):
    responses = [
        await planner_client.post("/events", json=event_data(client_name="a\nb")),
        await planner_client.post(f"/events/{event.id}/tasks", json={"title": "a\nb"}),
    ]
    for response in responses:
        assert details(response)[0]["message"] == (
            "This needs readable text, without line breaks or hidden characters."
        )
