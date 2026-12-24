"""Questions about different events at the same moment, on real connections. Each has its own words,
and none may turn up in the answer, the stream or the prompt of another."""

import asyncio
import json
import uuid
from collections import defaultdict
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

import pytest
from httpx import AsyncClient
from sqlalchemy import text

from app.ai.assistant_answer import AssistantParts
from app.core.checkpoints import SCHEMA, open_checkpoints
from app.main import create_app
from app.services.assistant_cleanup import CHECKPOINT_TABLES
from tests.ai.fake_chat import FakeChat, calls
from tests.ai.fake_embedder import FakeEmbedder
from tests.assistant_helpers import look, read_events, send
from tests.conftest import client_for, delete_user, log_in
from tests.factories import create_event
from tests.proposal_helpers import approve, refusal, reject, titles
from tests.quote_helpers import add_contract

# The first two events are in one workspace, the third in another.
WORDS = ("Amberhall", "Birchhall", "Cedarhall")


def words_in(said: str) -> list[str]:
    return [word for word in WORDS if word in said]


@dataclass
class Asked:
    client: AsyncClient
    event_id: str
    word: str
    document_id: str
    events: list = field(default_factory=list)

    @property
    def run(self) -> dict:
        return self.events[-1][1]["run"]

    def only_own_word(self, said: str) -> bool:
        return words_in(said) == [self.word]


class Together(FakeChat):
    """Searches, waits until every question has its results, then repeats and suggests them."""

    def __init__(self, questions: int):
        super().__init__()
        self.everybody = asyncio.Barrier(questions)

    async def stream(self, messages, tools):
        self.prompts.append(messages)
        await asyncio.wait_for(self.everybody.wait(), 5)
        if messages[-1].type != "tool":
            answer = calls(("search_documents", '{"query": "deposit"}'))
        else:
            found = json.loads(messages[-1].text)["passages"]
            said = " ".join(f"{passage['text']} {passage['number']}" for passage in found)
            title = " ".join(passage["text"] for passage in found)
            answer = calls(("propose_task", json.dumps({"title": title})), text=said)
        for piece in answer:
            yield piece.model_copy(update={"id": f"answer-{len(messages)}"})


@pytest.fixture
async def real_app(settings) -> AsyncIterator:
    app = create_app(settings)
    app.state.embedder = FakeEmbedder()
    # Where the helper that adds documents looks for its sessions.
    app.state.test_sessions = app.state.sessions
    async with open_checkpoints(settings) as saver:
        app.state.assistant = AssistantParts(None, saver)
        yield app
    await app.state.engine.dispose()


async def delete_graphs_and_jobs(app) -> None:
    """They have no link to a planner, so deleting the planners leaves them behind."""
    async with app.state.sessions() as session:
        for table in CHECKPOINT_TABLES:
            await session.execute(text(f"DELETE FROM {SCHEMA}.{table}"))
        await session.execute(text("DELETE FROM procrastinate_jobs"))
        await session.commit()


@pytest.fixture
async def asked(real_app) -> AsyncIterator[list[Asked]]:
    """Three events with nearly the same contract, whose planners all ask at once."""
    app, users = real_app, [uuid.uuid4(), uuid.uuid4()]
    planners = [client_for(app, await log_in(app.state.sessions, user)) for user in users]
    try:
        # Another test may have left a waiting graph.
        await delete_graphs_and_jobs(app)
        for client in planners:
            body = {"business_name": "Same name", "currency": "INR"}
            (await client.post("/workspaces", json=body)).raise_for_status()
        three = []
        for client, word in zip([planners[0], *planners], WORDS, strict=True):
            event_id = (await create_event(client))["id"]
            contract = f"The deposit for {word} is 10,000."
            three.append(
                Asked(client, event_id, word, await add_contract(app, client, event_id, contract))
            )
        yield three
    finally:
        for client in planners:
            await client.aclose()
        await delete_graphs_and_jobs(app)
        for user in users:
            async with app.state.sessions() as session:
                await delete_user(session, user)


async def ask_together(app, asked: list[Asked], request_ids: list) -> Together:
    chat = Together(len(asked))
    parts = app.state.assistant
    app.state.assistant = AssistantParts(chat, parts.checkpointer)
    replies = await asyncio.gather(
        *[
            send(one.client, one.event_id, request_id=request_id)
            for one, request_id in zip(asked, request_ids, strict=True)
        ]
    )
    for one, reply in zip(asked, replies, strict=True):
        assert reply.status_code == 200, reply.text
        one.events = read_events(reply.text)
    return chat


async def saved_graphs(app) -> dict[str, str]:
    """Everything the checkpointer has stored, by its thread."""
    saved = defaultdict(str)
    async with app.state.sessions() as session:
        for table in CHECKPOINT_TABLES:
            for row in await session.execute(text(f"SELECT * FROM {SCHEMA}.{table}")):
                saved[row.thread_id] += repr(tuple(row))
    return saved


def told(chat: Together) -> list[str]:
    """What the model was given in each request, without its fixed instructions."""
    return ["\n".join(message.text for message in prompt[1:]) for prompt in chat.prompts]


async def test_questions_at_the_same_moment_share_nothing(real_app, asked):
    same = uuid.uuid4()
    # The first and the last send the same id, from different workspaces.
    chat = await ask_together(real_app, asked, [same, uuid.uuid4(), same])
    assert len({one.run["id"] for one in asked}) == 3
    for one in asked:
        assert one.run["status"] == "waiting"
        assert one.only_own_word(json.dumps(one.events))
        assert {data["run_id"] for name, data in one.events if name == "started"} == {one.run["id"]}
        assert [source["document_id"] for source in one.run["sources"]] == [one.document_id]
        [proposal] = one.run["proposals"]
        assert one.only_own_word(proposal["content"]["title"])
        assert await look(one.client, one.event_id) == {
            "ready": True,
            "documents": 1,
            "runs": [one.run],
        }

    # Nobody had read anything when all asked. Then each model was given one contract, its own.
    assert [words_in(said) for said in told(chat)[:3]] == [[]] * 3
    assert sorted(words_in(said) for said in told(chat)[3:]) == [[word] for word in WORDS]

    # One graph waits for each run, and none keeps a word of a document or a question.
    saved = await saved_graphs(real_app)
    assert set(saved) == {one.run["id"] for one in asked}
    for graph in saved.values():
        assert words_in(graph) == [] and "deposit" not in graph

    # The next question is told what was said before, but only about its own event.
    chat = await ask_together(real_app, asked, [uuid.uuid4() for _ in asked])
    for requests in (told(chat)[:3], told(chat)[3:]):
        assert sorted(words_in(said) for said in requests) == [[word] for word in WORDS]
        assert all("<suggestions_so_far>" in said for said in requests)


async def test_a_question_is_only_a_repeat_within_its_workspace(real_app, asked):
    first, second, other = asked
    same = uuid.uuid4()
    await ask_together(real_app, [first, other], [same, same])
    again = await send(second.client, second.event_id, request_id=same)
    assert refusal(again) == (409, "question_repeated")
    # The refusal names no run, and the other event shows nothing of it.
    assert first.run["id"] not in again.text
    assert (await look(second.client, second.event_id))["runs"] == []


def without_request_id(reply) -> tuple[int, dict]:
    error = {name: value for name, value in reply.json()["error"].items() if name != "request_id"}
    return reply.status_code, error


async def test_a_stranger_cannot_see_or_decide_anything(real_app, asked):
    await ask_together(real_app, asked, [uuid.uuid4() for _ in asked])
    first, second, other = asked
    [mine] = first.run["proposals"]
    made_up = mine | {"id": str(uuid.uuid4())}
    for stranger, owner in [(other, first), (first, other)]:
        client, [proposal] = stranger.client, owner.run["proposals"]
        nowhere = uuid.uuid4()
        # Exactly the answer for something that does not exist.
        for theirs, nothing in [
            (await approve(client, proposal), await approve(client, made_up)),
            (await reject(client, proposal), await reject(client, made_up)),
            (await send(client, owner.event_id), await send(client, nowhere)),
            (
                await client.get(f"/events/{owner.event_id}/assistant"),
                await client.get(f"/events/{nowhere}/assistant"),
            ),
            (
                await client.get(f"/events/{owner.event_id}/search?q=deposit"),
                await client.get(f"/events/{nowhere}/search?q=deposit"),
            ),
        ]:
            assert without_request_id(theirs) == without_request_id(nothing)
            assert theirs.status_code == 404

    # A decision ends its own run and graph, and leaves the others waiting.
    assert (await approve(first.client, mine)).status_code == 200
    states = [(await look(one.client, one.event_id))["runs"][0]["status"] for one in asked]
    assert states == ["done", "waiting", "waiting"]
    assert set(await saved_graphs(real_app)) == {second.run["id"], other.run["id"]}
    for one in asked:
        added = mine["content"]["title"] in await titles(one.client, one.event_id)
        assert added == (one is first)
