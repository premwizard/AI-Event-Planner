"""Suggestions of the assistant for the tests, stored the way its tools will store them."""

import uuid

from app.models import AssistantRun, Event, Workspace
from app.models.enums import ProposalKind
from app.schemas.assistant import MessageContent, TaskContent
from app.services.proposals import create_proposal, show_proposals

TASK = TaskContent(title="Pay the deposit", due_date="2027-03-01")
MESSAGE = MessageContent(recipient="Saffron Table", body="Can you hold the date?")


async def add_run(session, event_id: str) -> uuid.UUID:
    event = await session.get(Event, uuid.UUID(event_id))
    run = AssistantRun(
        workspace_id=event.workspace_id,
        event_id=event.id,
        request_id=uuid.uuid4(),
        question="What is next?",
    )
    session.add(run)
    await session.commit()
    return run.id


async def store(session, event_id: str, content, run_id=None):
    """The kind follows from the content. A quote is suggested by its id."""
    run_id = run_id or await add_run(session, event_id)
    event = await session.get(Event, uuid.UUID(event_id))
    workspace = await session.get(Workspace, event.workspace_id)
    kinds = {TaskContent: ProposalKind.ADD_TASK, MessageContent: ProposalKind.MESSAGE_DRAFT}
    kind = kinds.get(type(content), ProposalKind.SELECT_QUOTE)
    return await create_proposal(session, workspace, event.id, run_id, kind, content)


async def suggest(sessions, event_id: str, content) -> dict:
    """What the planner's screen gets to see of a new suggestion."""
    async with sessions() as session:
        proposal = await store(session, event_id, content)
        return (await show_proposals(session, [proposal]))[0].model_dump(mode="json")


def approval(shown: dict, **edited) -> dict:
    """What the screen sends back, with the planner's edits."""
    return {"content": shown["content"] | edited, "quote_version": shown["quote_version"]}


def approve(client, shown: dict, **edited):
    return client.post(f"/proposals/{shown['id']}/approve", json=approval(shown, **edited))


def reject(client, shown: dict):
    return client.post(f"/proposals/{shown['id']}/reject")


def refusal(r) -> tuple[int, str]:
    return r.status_code, r.json()["error"]["code"]


async def titles(client, event_id: str) -> list[str]:
    r = await client.get(f"/events/{event_id}/tasks?limit=100")
    return [task["title"] for task in r.json()["items"]]
