"""A change that arrives while the event is being completed."""

from functools import partial

import pytest

from tests.factories import completion_data, create_event
from tests.locks import race

CHANGES = {
    "edit": ("PATCH", "/events/{event}", {"name": "Renamed"}),
    "stage": ("POST", "/events/{event}/stage", {"stage": "booked"}),
    "task": ("PATCH", "/tasks/{task}", {"done": True}),
}


async def prepare(client, kind: str):
    """An event, the two competing requests, and how to read what the change touches."""
    event_id = (await create_event(client))["id"]
    tasks_url = f"/events/{event_id}/tasks"
    task_id = (await client.get(tasks_url)).json()["items"][0]["id"]
    method, url, body = CHANGES[kind]

    change = partial(client.request, method, url.format(event=event_id, task=task_id), json=body)
    complete = partial(client.post, f"/events/{event_id}/complete", json=completion_data())

    async def saved():
        event = (await client.get(f"/events/{event_id}")).json()
        task = (await client.get(tasks_url)).json()["items"][0]
        return {"edit": event["name"], "stage": event["stage"], "task": task["done"]}[kind]

    return event_id, change, complete, saved


@pytest.mark.parametrize("kind", CHANGES)
async def test_change_queued_behind_completion_is_refused(app, real_planner, kind):
    event_id, change, complete, saved = await prepare(real_planner, kind)
    before = await saved()
    completed, changed = await race(app, event_id, complete, change)
    assert completed.status_code == 200
    assert (changed.status_code, changed.json()["error"]["code"]) == (409, "event_closed")
    # Completing sets the stage itself; the other two must be as they were.
    assert await saved() == ("completed" if kind == "stage" else before)


@pytest.mark.parametrize(
    "kind,expected", [("edit", "Renamed"), ("stage", "completed"), ("task", True)]
)
async def test_change_queued_ahead_of_completion_is_kept(app, real_planner, kind, expected):
    event_id, change, complete, saved = await prepare(real_planner, kind)
    changed, completed = await race(app, event_id, change, complete)
    assert (changed.status_code, completed.status_code) == (200, 200)
    assert await saved() == expected
