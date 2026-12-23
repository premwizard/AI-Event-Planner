"""Importing the same events again saves nothing twice."""

import asyncio

import pytest
from sqlalchemy import select

from app.models.workspace import Workspace
from tests.factories import completion_data, create_event
from tests.integration.test_past_events import add, listed, upload
from tests.locks import wait_for_waiters
from tests.unit.csv_helpers import GOOD, csv_bytes

SEN = "Sen,birthday,2025-03-01,40,,,1200,,,,\n"


async def import_rows(client, *rows: str) -> dict:
    response = await upload(client, csv_bytes(*rows))
    assert response.status_code == 201, response.text
    return response.json()


async def test_a_repeated_file_is_skipped_and_reported(planner_client):
    first = await import_rows(planner_client, GOOD, SEN)
    assert (first["imported"], first["skipped"]) == (2, [])
    second = await import_rows(planner_client, GOOD, SEN)
    assert second == {
        "imported": 0,
        "skipped": [
            {"row": 2, "name": "Rao", "event_date": "2025-02-10"},
            {"row": 3, "name": "Sen", "event_date": "2025-03-01"},
        ],
        "events": [],
    }
    assert len((await listed(planner_client))["items"]) == 2


async def test_rows_are_numbered_as_in_the_spreadsheet(planner_client):
    # One cell holds two lines and one row is blank. A spreadsheet counts each as one row.
    noted = '"Rao","wedding\n",2025-02-10,150,,4200,,,,,\n'
    body = await import_rows(planner_client, SEN, ",,,,,,,,,,\n", noted, GOOD, SEN)
    assert [event["name"] for event in body["events"]] == ["Sen", "Rao"]
    assert [(item["row"], item["name"]) for item in body["skipped"]] == [(5, "Rao"), (6, "Sen")]


@pytest.mark.parametrize(
    "row,skipped",
    [
        ("  rAO ,wedding,2025-02-10,150,,99,,,,,\n", True),
        ("Rao family,wedding,2025-02-10,150,,4200,,,,,\n", False),
        ("Rao,birthday,2025-02-10,150,,4200,,,,,\n", False),
        ("Rao,wedding,2025-02-11,150,,4200,,,,,\n", False),
        ("Rao,wedding,2025-02-10,151,,4200,,,,,\n", False),
    ],
)
async def test_what_counts_as_the_same_event(planner_client, row, skipped):
    in_one_file = await import_rows(planner_client, GOOD, row)
    assert (in_one_file["imported"], len(in_one_file["skipped"])) == (2 - skipped, skipped)
    again = await import_rows(planner_client, row)
    assert (again["imported"], len(again["skipped"])) == (0, 1)


async def test_events_from_anywhere_in_the_app_count(planner_client, other_planner_client):
    await add(planner_client, name="RAO")
    same_as_sen = {"event_type": "birthday", "event_date": "2025-03-01", "guest_count": 40}
    finished = await create_event(planner_client, name="sen", **same_as_sen)
    url = f"/events/{finished['id']}/complete"
    (await planner_client.post(url, json=completion_data())).raise_for_status()
    assert (await import_rows(planner_client, GOOD, SEN))["imported"] == 0
    # Another workspace's events do not.
    assert (await import_rows(other_planner_client, GOOD, SEN))["imported"] == 2


async def test_an_event_still_being_planned_does_not_count(planner_client):
    await create_event(planner_client, name="Rao", event_date="2025-02-10")
    assert (await import_rows(planner_client, GOOD))["imported"] == 1


async def test_the_same_file_twice_at_once_is_saved_once(app, real_planner):
    async with app.state.sessions() as holder:
        # Both imports queue behind this lock, so neither can have saved before the other looks.
        query = select(Workspace.id).where(Workspace.business_name == "Race")
        await holder.execute(query.with_for_update())
        tasks = []
        for count in (1, 2):
            tasks.append(asyncio.create_task(import_rows(real_planner, GOOD, SEN)))
            await wait_for_waiters(app, count)
        await holder.commit()
    replies = await asyncio.gather(*tasks)
    assert [(reply["imported"], len(reply["skipped"])) for reply in replies] == [(2, 0), (0, 2)]
    assert len((await listed(real_planner))["items"]) == 2
