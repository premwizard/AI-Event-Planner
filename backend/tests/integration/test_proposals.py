"""Suggested changes: storing them, and what happens when the planner decides."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import update

from app.core.errors import AppError
from app.models import AssistantProposal, VendorQuote
from app.models.base import utc_now
from app.models.enums import ProposalStatus, QuoteStatus
from app.schemas.assistant import TaskContent
from app.services.proposals import expire_proposals, show_proposals
from tests.factories import completion_data, create_event
from tests.proposal_helpers import (
    MESSAGE,
    TASK,
    add_run,
    approval,
    approve,
    refusal,
    reject,
    store,
    suggest,
    titles,
)
from tests.quote_helpers import add_quote, line, quote_data


@pytest.fixture
def sessions(app):
    return app.state.test_sessions


@pytest.fixture
async def quote(planner_client, event):
    return await add_quote(planner_client, event.id, line("5000"))


async def is_chosen(client, quote) -> bool:
    return (await client.get(f"/vendor-quotes/{quote['id']}")).json()["selected"]


async def change_row(session, table, row_id, **values):
    await session.execute(update(table).where(table.id == uuid.UUID(row_id)).values(**values))
    await session.commit()


async def test_the_same_suggestion_twice_in_a_run_is_stored_once(session, event, quote):
    run_id = await add_run(session, event.id)
    for content in (TASK, uuid.UUID(quote["id"])):
        first = await store(session, event.id, content, run_id)
        assert (await store(session, event.id, content, run_id)).id == first.id
    assert (await store(session, event.id, TASK)).id != first.id


async def test_a_run_suggests_at_most_three_changes(session, event):
    run_id = await add_run(session, event.id)
    for number in range(3):
        content = TaskContent(title=f"Call {number}", due_date=None)
        await store(session, event.id, content, run_id)
    with pytest.raises(AppError, match="at most 3"):
        await store(session, event.id, TASK, run_id)
    # One that is there already is still found.
    await store(session, event.id, content, run_id)


async def test_a_suggestion_stays_in_its_own_event(planner_client, session, event, quote):
    other = (await create_event(planner_client))["id"]
    with pytest.raises(AppError) as error:
        await store(session, other, uuid.UUID(quote["id"]))
    assert error.value.code == "vendor_quote_not_found"
    with pytest.raises(AppError) as error:
        await store(session, other, TASK, await add_run(session, event.id))
    assert error.value.code == "run_not_found"


async def test_a_quote_that_cannot_be_chosen_is_not_suggested(planner_client, session, event):
    draft = await add_quote(planner_client, event.id, confirm=False)
    with pytest.raises(AppError) as error:
        await store(session, event.id, uuid.UUID(draft["id"]))
    assert error.value.code == "quote_not_confirmed"


async def test_a_suggestion_changes_nothing_by_itself(planner_client, sessions, event, quote):
    await suggest(sessions, event.id, TASK)
    await suggest(sessions, event.id, uuid.UUID(quote["id"]))
    assert TASK.title not in await titles(planner_client, event.id)
    assert not await is_chosen(planner_client, quote)


async def test_an_approved_task_is_saved_as_edited(planner_client, sessions, event):
    shown = await suggest(sessions, event.id, TASK)
    r = await approve(planner_client, shown, title="Pay the hall", due_date=None)
    content = {"title": "Pay the hall", "due_date": None}
    assert (r.status_code, r.json()) == (200, shown | {"content": content, "status": "approved"})
    tasks = (await planner_client.get(f"/events/{event.id}/tasks?limit=100")).json()["items"]
    [task] = [task for task in tasks if task["title"] == "Pay the hall"]
    assert (task["due_date"], task["stage"], task["done"]) == (None, "inquiry", False)


async def test_an_approved_message_is_the_saved_draft(planner_client, sessions, event):
    shown = await suggest(sessions, event.id, MESSAGE)
    r = await approve(planner_client, shown, body="Please hold 20 March.")
    assert (r.status_code, r.json()["content"]["body"]) == (200, "Please hold 20 March.")


async def test_an_approved_quote_is_chosen(planner_client, sessions, event, quote):
    shown = await suggest(sessions, event.id, uuid.UUID(quote["id"]))
    assert shown["content"] == {
        "quote_id": quote["id"],
        "vendor_name": "Saffron Table",
        "total": "5000.00",
        "currency": "INR",
        "paid_twice": [],
    }
    r = await approve(planner_client, shown)
    assert (r.status_code, r.json()) == (200, shown | {"status": "approved"})
    assert await is_chosen(planner_client, quote)


@pytest.mark.parametrize("content", [TASK, MESSAGE, "quote"])
async def test_the_same_approval_again_gives_the_same_answer(
    planner_client, sessions, event, quote, content
):
    content = uuid.UUID(quote["id"]) if content == "quote" else content
    shown = await suggest(sessions, event.id, content)
    first = await approve(planner_client, shown)
    # Also when the planner went on in the meantime: the old request must not choose it again.
    path = f"/vendor-quotes/{quote['id']}/selected"
    await planner_client.put(path, json={"selected": False})
    await planner_client.post(f"/events/{event.id}/complete", json=completion_data())
    again = await approve(planner_client, shown)
    assert (first.status_code, again.status_code) == (200, 200)
    assert again.json() == first.json()
    assert (await titles(planner_client, event.id)).count(TASK.title) == (content == TASK)
    assert not await is_chosen(planner_client, quote)


async def test_a_decision_is_final(planner_client, sessions, event):
    shown = await suggest(sessions, event.id, TASK)
    assert (await approve(planner_client, shown)).status_code == 200
    assert refusal(await approve(planner_client, shown, title="Other")) == (409, "proposal_decided")
    assert refusal(await reject(planner_client, shown)) == (409, "proposal_decided")
    assert "Other" not in await titles(planner_client, event.id)

    shown = await suggest(sessions, event.id, TASK)
    first, again = await reject(planner_client, shown), await reject(planner_client, shown)
    assert (first.status_code, first.json()) == (200, shown | {"status": "rejected"})
    assert again.json() == first.json()
    assert refusal(await approve(planner_client, shown)) == (409, "proposal_decided")
    assert (await titles(planner_client, event.id)).count(TASK.title) == 1


@pytest.mark.parametrize("cleaned_up", [False, True])
async def test_an_expired_suggestion_cannot_be_decided(
    planner_client, sessions, session, event, cleaned_up
):
    shown = await suggest(sessions, event.id, TASK)
    await change_row(session, AssistantProposal, shown["id"], expires_at=utc_now())
    if cleaned_up:
        assert await expire_proposals(session) == 1
    for decide in (approve, reject):
        assert refusal(await decide(planner_client, shown)) == (409, "proposal_expired")
    assert TASK.title not in await titles(planner_client, event.id)
    proposal = await session.get(AssistantProposal, uuid.UUID(shown["id"]))
    [seen] = await show_proposals(session, [proposal])
    assert seen.status == ProposalStatus.EXPIRED


async def test_the_cleanup_leaves_decided_and_newer_ones(planner_client, sessions, session, event):
    decided, pending = [await suggest(sessions, event.id, TASK) for _ in range(2)]
    await approve(planner_client, decided)
    past = utc_now() - timedelta(minutes=1)
    await change_row(session, AssistantProposal, decided["id"], expires_at=past)
    assert await expire_proposals(session) == 0
    assert (await approve(planner_client, pending)).status_code == 200


@pytest.mark.parametrize("wrong", [MESSAGE, "quote"])
async def test_a_content_of_another_kind_is_refused(planner_client, sessions, event, quote, wrong):
    task = await suggest(sessions, event.id, TASK)
    wrong = uuid.UUID(quote["id"]) if wrong == "quote" else wrong
    other = await suggest(sessions, event.id, wrong)
    for shown, content in ((task, other["content"]), (other, task["content"])):
        r = await approve(planner_client, shown | {"content": content})
        assert refusal(r) == (422, "validation_error")
    assert not await is_chosen(planner_client, quote)


@pytest.mark.parametrize("edited", [{"title": " "}, {"due_date": "soon"}, {"done": True}])
async def test_an_edit_is_checked_like_any_task(planner_client, sessions, event, edited):
    shown = await suggest(sessions, event.id, TASK)
    assert refusal(await approve(planner_client, shown, **edited)) == (422, "validation_error")
    assert (await approve(planner_client, shown)).status_code == 200


async def test_a_quote_cannot_be_edited_in_its_approval(planner_client, sessions, event, quote):
    shown = await suggest(sessions, event.id, uuid.UUID(quote["id"]))
    other = await add_quote(planner_client, event.id, line("1"))
    edits = [{"quote_id": other["id"]}, {"vendor_name": "X"}, {"total": "1"}, {"currency": "USD"}]
    for edited in edits:
        assert refusal(await approve(planner_client, shown, **edited)) == (409, "quote_changed")
    for version in (None, shown["quote_version"] + 1):
        r = await approve(planner_client, shown | {"quote_version": version})
        assert refusal(r) == (409, "quote_changed")
    assert not await is_chosen(planner_client, quote)
    assert not await is_chosen(planner_client, other)
    # Nothing was saved, so the right answer still counts.
    assert (await approve(planner_client, shown)).status_code == 200


async def test_a_quote_changed_since_is_refused(planner_client, sessions, event, quote):
    shown = await suggest(sessions, event.id, uuid.UUID(quote["id"]))
    path = f"/vendor-quotes/{quote['id']}"
    changed = await planner_client.put(path, json=quote_data(line("9000")))
    assert changed.status_code == 200
    # Not even with the newer version, because the suggestion was about the older one.
    for version in (shown["quote_version"], changed.json()["version"]):
        r = await approve(planner_client, shown | {"quote_version": version})
        assert refusal(r) == (409, "quote_changed")
    assert not await is_chosen(planner_client, quote)
    assert (await reject(planner_client, shown)).status_code == 200


@pytest.mark.parametrize(
    "values,code",
    [
        ({"status": QuoteStatus.DRAFT}, "quote_not_confirmed"),
        ({"currency": "USD"}, "currency_differs"),
        # A "$" that was read in the document, and that nobody has explained yet.
        (
            {"sources": {"currency": {"verified": False, "may_be": ["USD", "AUD"]}}},
            "currency_differs",
        ),
    ],
)
async def test_approving_refuses_what_choosing_refuses(
    planner_client, sessions, session, event, quote, values, code
):
    shown = await suggest(sessions, event.id, uuid.UUID(quote["id"]))
    # Straight into the row, so that the version alone does not give it away.
    await change_row(session, VendorQuote, quote["id"], **values)
    path = f"/vendor-quotes/{quote['id']}/selected"
    chosen = await planner_client.put(path, json={"selected": True})
    approved = await approve(planner_client, shown)
    assert refusal(chosen) == refusal(approved) == (409, code)
    assert approved.json() == chosen.json()
    proposal = await session.get(AssistantProposal, uuid.UUID(shown["id"]), populate_existing=True)
    assert (proposal.status, proposal.decided_at) == (ProposalStatus.PENDING, None)


async def test_a_deleted_quote_cannot_be_chosen(planner_client, sessions, event, quote):
    shown = await suggest(sessions, event.id, uuid.UUID(quote["id"]))
    await planner_client.delete(f"/vendor-quotes/{quote['id']}")
    assert refusal(await approve(planner_client, shown)) == (404, "vendor_quote_not_found")
    rejected = await reject(planner_client, shown)
    assert rejected.json() == shown | {"status": "rejected"}


async def test_a_closed_event_can_only_reject(planner_client, sessions, event):
    task, message = [await suggest(sessions, event.id, content) for content in (TASK, MESSAGE)]
    await planner_client.post(f"/events/{event.id}/complete", json=completion_data())
    for shown in (task, message):
        assert refusal(await approve(planner_client, shown)) == (409, "event_closed")
        assert (await reject(planner_client, shown)).status_code == 200
    assert TASK.title not in await titles(planner_client, event.id)


async def test_paid_twice_follows_the_other_vendors(planner_client, sessions, event, quote):
    shown = await suggest(sessions, event.id, uuid.UUID(quote["id"]))
    # These two share the staff, which has nothing to do with the suggested quote.
    both = [line("10"), line("20", service="staff")]
    for _ in range(2):
        await add_quote(planner_client, event.id, *both, selected=True)
    # The screen still shows the older list, which does not stand in the way.
    r = await approve(planner_client, shown)
    assert (r.status_code, r.json()["content"]["paid_twice"]) == (200, ["food"])


async def test_another_workspace_finds_nothing(
    planner_client, other_planner_client, sessions, event
):
    shown = await suggest(sessions, event.id, TASK)
    for decide in (approve, reject):
        assert refusal(await decide(other_planner_client, shown)) == (404, "proposal_not_found")
    missing = shown | {"id": str(uuid.uuid4())}
    assert refusal(await approve(planner_client, missing)) == (404, "proposal_not_found")
    assert (await approve(planner_client, shown)).status_code == 200


async def test_both_decisions_need_a_login(client):
    path = f"/proposals/{uuid.uuid4()}"
    body = approval({"content": TASK.model_dump(mode="json"), "quote_version": None})
    assert (await client.post(f"{path}/approve", json=body)).status_code == 401
    assert (await client.post(f"{path}/reject")).status_code == 401
