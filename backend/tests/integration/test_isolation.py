"""One workspace can never see or change another's data."""

import pytest

from tests.factories import completion_data, create_event


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("GET", "", None),
        ("PATCH", "", {"name": "Taken"}),
        ("POST", "/stage", {"stage": "booked"}),
        ("POST", "/complete", completion_data()),
    ],
)
async def test_other_workspace_event_is_404(
    planner_client, other_planner_client, event, method, path, body
):
    before = (await planner_client.get(f"/events/{event.id}")).json()
    r = await other_planner_client.request(method, f"/events/{event.id}{path}", json=body)
    assert (r.status_code, r.json()["error"]["code"]) == (404, "event_not_found")
    assert (await planner_client.get(f"/events/{event.id}")).json() == before


async def test_lists_show_only_own_events(planner_client, other_planner_client):
    mine = await create_event(planner_client)
    theirs = await create_event(other_planner_client)
    page = (await planner_client.get("/events")).json()
    assert [e["id"] for e in page["items"]] == [mine["id"]]
    assert theirs["id"] != mine["id"]


async def test_another_workspaces_cursor_reveals_nothing(planner_client, other_planner_client):
    for _ in range(2):
        await create_event(other_planner_client)
    cursor = (await other_planner_client.get("/events?limit=1")).json()["next_cursor"]
    page = (await planner_client.get(f"/events?cursor={cursor}")).json()
    assert page == {"items": [], "next_cursor": None}
