"""Vendor quote changes that arrive while the event is being completed or its price is saved."""

from functools import partial

import pytest

from tests.factories import completion_data, create_event
from tests.locks import race
from tests.quote_helpers import add_quote, line, quote_data

CHANGES = {
    "edit": ("PUT", "", quote_data(line("70"))),
    "choose": ("PUT", "/selected", {"selected": True}),
    "delete": ("DELETE", "", None),
}


async def prepare(client, kind: str):
    event_id = (await create_event(client))["id"]
    quote = await add_quote(client, event_id, line("50", "music", "sound"))
    path = f"/vendor-quotes/{quote['id']}"
    method, ending, body = CHANGES[kind]
    return event_id, path, partial(client.request, method, path + ending, json=body)


@pytest.mark.parametrize("kind", CHANGES)
async def test_a_change_behind_completion_is_refused(app, real_planner, kind):
    event_id, path, change = await prepare(real_planner, kind)
    before = (await real_planner.get(path)).json()
    complete = partial(real_planner.post, f"/events/{event_id}/complete", json=completion_data())
    completed, changed = await race(app, event_id, complete, change)
    assert completed.status_code == 200
    assert (changed.status_code, changed.json()["error"]["code"]) == (409, "event_closed")
    assert (await real_planner.get(path)).json() == before


async def test_completion_behind_a_choice_asks_for_its_cost(app, real_planner):
    event_id, _, change = await prepare(real_planner, "choose")
    complete = partial(real_planner.post, f"/events/{event_id}/complete", json=completion_data())
    chosen, completed = await race(app, event_id, change, complete)
    assert (chosen.status_code, completed.status_code) == (200, 422)
    assert completed.json()["error"]["details"][0]["field"] == "body.costs.music"


async def test_a_new_quote_behind_completion_is_refused(app, real_planner):
    event_id = (await create_event(real_planner))["id"]
    path = f"/events/{event_id}/vendor-quotes"
    complete = partial(real_planner.post, f"/events/{event_id}/complete", json=completion_data())
    create = partial(real_planner.post, path, json=quote_data())
    completed, created = await race(app, event_id, complete, create)
    assert (completed.status_code, created.status_code) == (200, 409)
    assert created.json()["error"]["code"] == "event_closed"
    assert (await real_planner.get(path)).json()["items"] == []
