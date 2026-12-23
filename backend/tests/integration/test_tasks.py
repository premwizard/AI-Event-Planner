"""Tasks and deadlines of an event."""

import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.enums import Stage
from app.models.event import Event, EventTask
from app.services import default_tasks
from tests.factories import completion_data, create_event, event_data

DEFAULTS = [
    ("inquiry", "Confirm date and guest count"),
    ("inquiry", "Ask for budget and priorities"),
    ("quoted", "Collect vendor quotes"),
    ("quoted", "Send client price"),
    ("booked", "Sign client contract"),
    ("booked", "Pay vendor deposits"),
    ("planning", "Confirm menu"),
    ("planning", "Finalise schedule"),
    ("event_week", "Confirm vendor arrival times"),
    ("event_week", "Share final guest count"),
]


async def tasks_of(client, event_id) -> list[dict]:
    response = await client.get(f"/events/{event_id}/tasks?limit=100")
    response.raise_for_status()
    return response.json()["items"]


async def test_new_event_has_the_default_tasks_in_order(planner_client, event):
    tasks = await tasks_of(planner_client, event.id)
    assert [(task["stage"], task["title"]) for task in tasks] == DEFAULTS
    assert {(task["done"], task["due_date"], task["event_id"]) for task in tasks} == {
        (False, None, event.id)
    }


async def test_pages_run_oldest_first_without_gaps(planner_client, event):
    url = f"/events/{event.id}/tasks?limit=3"
    titles, cursor = [], ""
    while cursor is not None:
        page = (await planner_client.get(url + (f"&cursor={cursor}" if cursor else ""))).json()
        titles += [task["title"] for task in page["items"]]
        cursor = page["next_cursor"]
    assert titles == [title for _, title in DEFAULTS]


async def test_new_task_takes_the_events_stage(planner_client, event):
    await planner_client.post(f"/events/{event.id}/stage", json={"stage": "booked"})
    url = f"/events/{event.id}/tasks"
    r = await planner_client.post(url, json={"title": "  Book a tent  "})
    assert r.status_code == 201
    task = r.json()
    assert (task["title"], task["stage"], task["done"]) == ("Book a tent", "booked", False)

    body = {"title": "Taste the cake", "stage": "planning", "due_date": "2027-02-01"}
    other = (await planner_client.post(url, json=body)).json()
    assert (other["stage"], other["due_date"]) == ("planning", "2027-02-01")
    assert (await tasks_of(planner_client, event.id))[-2:] == [task, other]


async def test_task_can_be_edited_finished_and_deleted(planner_client, event):
    first = (await tasks_of(planner_client, event.id))[0]
    url = f"/tasks/{first['id']}"
    r = await planner_client.patch(url, json={"title": "Fix the date", "due_date": "2027-01-10"})
    assert r.status_code == 200

    # What is left out of a change stays as it was.
    saved = (await planner_client.patch(url, json={"done": True})).json()
    assert saved == first | {"title": "Fix the date", "due_date": "2027-01-10", "done": True}
    assert (await tasks_of(planner_client, event.id))[0] == saved

    cleared = (await planner_client.patch(url, json={"due_date": None})).json()
    assert cleared == saved | {"due_date": None}

    r = await planner_client.delete(url)
    assert (r.status_code, r.content) == (204, b"")
    assert first["id"] not in [task["id"] for task in await tasks_of(planner_client, event.id)]
    r = await planner_client.delete(url)
    assert (r.status_code, r.json()["error"]["code"]) == (404, "task_not_found")


async def test_stage_change_counts_unfinished_tasks_being_left(planner_client, event):
    url = f"/events/{event.id}/stage"
    r = await planner_client.post(url, json={"stage": "quoted"})
    assert r.status_code == 200
    assert (r.json()["event"]["stage"], r.json()["unfinished_tasks"]) == ("quoted", 2)

    quoted = [t for t in await tasks_of(planner_client, event.id) if t["stage"] == "quoted"]
    await planner_client.patch(f"/tasks/{quoted[0]['id']}", json={"done": True})
    same = await planner_client.post(url, json={"stage": "quoted"})
    assert same.json()["unfinished_tasks"] == 0
    left = await planner_client.post(url, json={"stage": "cancelled"})
    assert left.json()["unfinished_tasks"] == 1


async def test_stage_change_counts_only_this_events_tasks(planner_client, event):
    # The other event has the same unfinished tasks in the same workspace.
    await create_event(planner_client)
    r = await planner_client.post(f"/events/{event.id}/stage", json={"stage": "quoted"})
    assert r.json()["unfinished_tasks"] == 2


async def test_another_workspace_gets_404(planner_client, other_planner_client, event):
    before = await tasks_of(planner_client, event.id)
    task_url = f"/tasks/{before[0]['id']}"
    attempts = [
        ("GET", f"/events/{event.id}/tasks", None, "event_not_found"),
        ("POST", f"/events/{event.id}/tasks", {"title": "Mine"}, "event_not_found"),
        ("PATCH", task_url, {"title": "Taken"}, "task_not_found"),
        ("DELETE", task_url, None, "task_not_found"),
    ]
    for method, url, body, code in attempts:
        r = await other_planner_client.request(method, url, json=body)
        assert (r.status_code, r.json()["error"]["code"]) == (404, code)
    assert await tasks_of(planner_client, event.id) == before


@pytest.mark.parametrize(
    "changes",
    [
        {"title": "   "},
        {"title": "x" * 201},
        {"title": "two\nlines"},
        {"title": None},
        {"stage": "completed"},
        {"stage": "cancelled"},
        {"stage": None},
        {"done": None},
        {"due_date": "soon"},
        {"event_id": str(uuid.uuid4())},
    ],
)
async def test_bad_task_is_422(planner_client, event, changes):
    before = await tasks_of(planner_client, event.id)
    body = {"title": "Fine"} | changes
    created = await planner_client.post(f"/events/{event.id}/tasks", json=body)
    edited = await planner_client.patch(f"/tasks/{before[0]['id']}", json=changes)
    assert (created.status_code, edited.status_code) == (422, 422)
    assert await tasks_of(planner_client, event.id) == before


@pytest.mark.parametrize("final", ["completed", "cancelled"])
async def test_closed_event_tasks_are_read_only(planner_client, event, final):
    before = await tasks_of(planner_client, event.id)
    url = f"/events/{event.id}"
    if final == "completed":
        await planner_client.post(f"{url}/complete", json=completion_data())
    else:
        await planner_client.post(f"{url}/stage", json={"stage": "cancelled"})

    task_url = f"/tasks/{before[0]['id']}"
    attempts = [
        await planner_client.post(f"{url}/tasks", json={"title": "Late", "stage": "inquiry"}),
        await planner_client.patch(task_url, json={"done": True}),
        await planner_client.delete(task_url),
    ]
    assert [(r.status_code, r.json()["error"]["code"]) for r in attempts] == [
        (409, "event_closed")
    ] * 3
    assert await tasks_of(planner_client, event.id) == before


async def test_event_and_its_tasks_are_saved_together(planner_client, monkeypatch):
    # A title the column cannot hold makes saving the tasks fail.
    monkeypatch.setattr(default_tasks, "DEFAULT_TASKS", ((Stage.INQUIRY, "x" * 201),))
    r = await planner_client.post("/events", json=event_data())
    assert r.status_code == 500
    assert (await planner_client.get("/events")).json()["items"] == []


async def test_database_refuses_a_task_from_another_workspace(planner_client, session):
    created = await create_event(planner_client)
    saved = await session.get(Event, uuid.UUID(created["id"]))
    session.add(
        EventTask(workspace_id=uuid.uuid4(), event_id=saved.id, stage=Stage.INQUIRY, title="x")
    )
    with pytest.raises(IntegrityError):
        await session.flush()
