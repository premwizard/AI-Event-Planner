"""Decisions that arrive at the same moment, each on its own database connection."""

import asyncio
import uuid
from functools import partial

import pytest
from sqlalchemy import select

from app.models import AssistantProposal, VendorQuote, Workspace
from app.models.base import utc_now
from app.models.enums import ProposalStatus
from app.schemas.assistant import TaskContent
from app.schemas.task import TaskCreate
from app.services.proposals import expire_proposals
from app.services.tasks import add_task
from app.services.vendor_quotes import choose_quote
from tests.factories import completion_data, create_event
from tests.locks import race, wait_for_waiters
from tests.proposal_helpers import TASK, add_run, approve, reject, store, suggest, titles
from tests.quote_helpers import add_quote, line, quote_data


@pytest.fixture
async def event_id(real_planner):
    return (await create_event(real_planner))["id"]


@pytest.fixture
async def task(app, event_id):
    return await suggest(app.state.sessions, event_id, TASK)


@pytest.fixture
async def quote(real_planner, event_id):
    return await add_quote(real_planner, event_id, line("50", "music", "sound"))


@pytest.fixture
async def choice(app, event_id, quote):
    return await suggest(app.state.sessions, event_id, uuid.UUID(quote["id"]))


def codes(*replies) -> list:
    return [r.status_code if r.is_success else r.json()["error"]["code"] for r in replies]


async def is_chosen(client, quote) -> bool:
    return (await client.get(f"/vendor-quotes/{quote['id']}")).json()["selected"]


async def test_the_same_approval_twice_makes_one_task(app, real_planner, event_id, task):
    send = partial(approve, real_planner, task)
    first, second = await race(app, event_id, send, send)
    assert codes(first, second) == [200, 200]
    assert first.json() == second.json()
    assert (await titles(real_planner, event_id)).count(TASK.title) == 1


async def test_two_tabs_with_different_text_save_only_the_first(app, real_planner, event_id, task):
    one, two = [partial(approve, real_planner, task, title=title) for title in ("One", "Two")]
    assert codes(*await race(app, event_id, one, two)) == [200, "proposal_decided"]
    saved = await titles(real_planner, event_id)
    assert ("One" in saved, "Two" in saved) == (True, False)


@pytest.mark.parametrize("approved_first", [True, False])
async def test_only_the_first_of_two_decisions_counts(
    app, real_planner, event_id, task, approved_first
):
    decisions = [partial(approve, real_planner, task), partial(reject, real_planner, task)]
    ordered = decisions if approved_first else decisions[::-1]
    assert codes(*await race(app, event_id, *ordered)) == [200, "proposal_decided"]
    assert (TASK.title in await titles(real_planner, event_id)) == approved_first


async def test_a_change_waits_for_the_commit_of_its_caller(app, real_planner, event_id, quote):
    """Without this, a connection lost at the last moment would leave half an approval."""
    async with app.state.sessions() as session:
        row = await session.get(VendorQuote, uuid.UUID(quote["id"]))
        workspace = await session.get(Workspace, row.workspace_id)
        await add_task(session, workspace.id, row.event_id, TaskCreate(title=TASK.title))
        await choose_quote(session, workspace, row.id, True)
    assert TASK.title not in await titles(real_planner, event_id)
    assert not await is_chosen(real_planner, quote)


async def test_the_same_choice_twice_gives_one_answer(app, real_planner, event_id, quote, choice):
    send = partial(approve, real_planner, choice)
    first, second = await race(app, event_id, send, send)
    assert codes(first, second) == [200, 200]
    assert first.json() == second.json()
    assert await is_chosen(real_planner, quote)


async def test_a_choice_behind_an_edit_is_refused(app, real_planner, event_id, quote, choice):
    path = f"/vendor-quotes/{quote['id']}"
    edit = partial(real_planner.put, path, json=quote_data(line("70", "music", "sound")))
    replies = await race(app, event_id, edit, partial(approve, real_planner, choice))
    assert codes(*replies) == [200, "quote_changed"]
    assert not await is_chosen(real_planner, quote)


async def test_a_choice_behind_a_deletion_is_refused(app, real_planner, event_id, quote, choice):
    remove = partial(real_planner.delete, f"/vendor-quotes/{quote['id']}")
    replies = await race(app, event_id, remove, partial(approve, real_planner, choice))
    assert codes(*replies) == [204, "vendor_quote_not_found"]


async def test_an_approval_behind_completion_is_refused(
    app, real_planner, event_id, task, quote, choice
):
    complete = partial(real_planner.post, f"/events/{event_id}/complete", json=completion_data())
    decisions = [partial(approve, real_planner, shown) for shown in (task, choice)]
    replies = await race(app, event_id, complete, *decisions)
    assert codes(*replies) == [200, "event_closed", "event_closed"]
    assert TASK.title not in await titles(real_planner, event_id)
    assert not await is_chosen(real_planner, quote)


async def test_a_suggestion_that_expires_while_waiting_is_refused(
    app, real_planner, event_id, task
):
    row = select(AssistantProposal).where(AssistantProposal.id == uuid.UUID(task["id"]))
    async with app.state.sessions() as holder:
        proposal = await holder.scalar(row.with_for_update())
        sent = asyncio.create_task(approve(real_planner, task))
        await wait_for_waiters(app, 1)
        # The time is up only after the request came in.
        proposal.expires_at = utc_now()
        await holder.commit()
    assert codes(await sent) == ["proposal_expired"]
    assert TASK.title not in await titles(real_planner, event_id)


async def test_the_cleanup_does_not_undo_a_decision_it_waited_for(app, real_planner, task):
    row = select(AssistantProposal).where(AssistantProposal.id == uuid.UUID(task["id"]))

    async def clean_up():
        async with app.state.sessions() as session:
            return await expire_proposals(session)

    async with app.state.sessions() as holder:
        (await holder.scalar(row)).expires_at = utc_now()
        await holder.commit()
        proposal = await holder.scalar(row.with_for_update())
        cleaning = asyncio.create_task(clean_up())
        await wait_for_waiters(app, 1)
        proposal.status = ProposalStatus.APPROVED
        await holder.commit()
    assert await cleaning == 0
    async with app.state.sessions() as session:
        assert (await session.scalar(row)).status == ProposalStatus.APPROVED


async def test_suggestions_at_the_same_moment_are_counted_together(app, real_planner, event_id):
    async with app.state.sessions() as session:
        run_id = await add_run(session, event_id)

    async def send(title):
        async with app.state.sessions() as session:
            content = TaskContent(title=title, due_date=None)
            try:
                return (await store(session, event_id, content, run_id)).id
            except Exception as error:
                return getattr(error, "code", error)

    names = ("One", "One", "Two", "Three", "Four")
    first, same, *others, last = await race(app, event_id, *[partial(send, n) for n in names])
    assert first == same
    assert len({first, *others}) == 3
    assert last == "too_many_proposals"
