"""Preparing documents for search: the job, running it again, and what it leaves behind."""

import uuid
from types import SimpleNamespace

import pytest
from sqlalchemy import select, text

from app.ai.embedding import EmbeddingUnavailable
from app.jobs import tasks
from app.jobs.queue import INDEX_DOCUMENT
from app.jobs.reindex import queue_documents
from app.jobs.worker import run_worker
from app.models.passage import DocumentPassage
from app.services.document_processing import Tools
from app.services.passages import MAX_CHARACTERS, MAX_TOKENS, index_document
from tests.ai.fake_embedder import FakeEmbedder
from tests.ai.fake_model import FakeModel
from tests.factories import create_event
from tests.quote_helpers import add_contract, read_with, upload

CONTRACT = """PAYMENT

The deposit is 1,45,000 and is due on signing.

CANCELLATION

A cancelled booking is refunded within thirty days."""
LONG = "\n\n".join(f"Guest number {n} sits at table {n} near the garden door." for n in range(60))


async def passages_of(session, document_id) -> list[DocumentPassage]:
    query = select(DocumentPassage).where(DocumentPassage.document_id == uuid.UUID(document_id))
    query = query.order_by(DocumentPassage.position).execution_options(populate_existing=True)
    return list(await session.scalars(query))


async def index_jobs(session) -> list:
    query = "SELECT args, lock, priority FROM procrastinate_jobs WHERE task_name = :name"
    return (await session.execute(text(query), {"name": INDEX_DOCUMENT})).all()


async def test_the_job_comes_with_the_pages_even_when_the_ai_cannot_read(
    planner_client, app, event, session
):
    document = (await upload(planner_client, event.id)).json()
    assert await index_jobs(session) == []
    await read_with(app, None, document["id"])
    after = (await planner_client.get(f"/documents/{document['id']}")).json()
    assert after["failure"]["code"] == "ai_not_set_up"
    [job] = await index_jobs(session)
    assert job.args == {"document_id": document["id"]}
    # Reading goes first, because a planner waits for it.
    assert (job.lock, job.priority) == (f"index:{document['id']}", -1)


async def test_passages_keep_their_place_and_their_vector(planner_client, app, event, session):
    embedder = FakeEmbedder()
    id_ = await add_contract(app, planner_client, event.id, CONTRACT, embedder)
    first, second = await passages_of(session, id_)
    assert (first.page, first.position, first.heading) == (1, 0, "PAYMENT")
    assert second.heading == "CANCELLATION"
    assert "1,45,000" in first.text
    assert (str(first.event_id), first.embedding_model) == (event.id, "fake")
    assert first.embedding == pytest.approx(embedder._vector(embedder.embedded[0]), abs=1e-6)
    assert embedder.embedded[1].startswith("CANCELLATION")


async def test_a_second_run_changes_nothing(planner_client, app, event, session):
    embedder = FakeEmbedder()
    id_ = await add_contract(app, planner_client, event.id, CONTRACT, embedder)
    before = [(p.id, p.text) for p in await passages_of(session, id_)]
    calls = len(embedder.embedded)
    await index_document(app.state.test_sessions, embedder, uuid.UUID(id_))
    # Without a model there is nothing to add either, and nothing is taken away.
    await index_document(app.state.test_sessions, None, uuid.UUID(id_))
    assert [(p.id, p.text) for p in await passages_of(session, id_)] == before
    assert len(embedder.embedded) == calls


async def test_the_size_of_a_passage(planner_client, app, event, session):
    embedder = FakeEmbedder()
    id_ = await add_contract(app, planner_client, event.id, LONG, embedder)
    sizes = [embedder.count_tokens(text) for text in embedder.embedded]
    assert len(sizes) > 1 and MAX_TOKENS / 2 < max(sizes) <= MAX_TOKENS
    id_ = await add_contract(app, planner_client, event.id, LONG + " Bye.", None)
    plain = await passages_of(session, id_)
    assert len(plain) > 1 and max(len(p.text) for p in plain) <= MAX_CHARACTERS
    assert {(p.embedding, p.embedding_model) for p in plain} == {(None, None)}


async def test_vectors_are_reused_within_a_workspace_only(
    planner_client, other_planner_client, app, event, session
):
    embedder = FakeEmbedder()
    first = await add_contract(app, planner_client, event.id, CONTRACT, embedder)
    embedder.embedded.clear()
    # Another file with the same passages and one more.
    longer = CONTRACT + "\n\nPARKING\n\nParking is free for guests."
    second = await add_contract(app, planner_client, event.id, longer, embedder)
    assert [words.split()[0] for words in embedder.embedded] == ["PARKING"]
    old, new = await passages_of(session, first), await passages_of(session, second)
    assert new[0].embedding == old[0].embedding
    embedder.embedded.clear()
    other = await create_event(other_planner_client)
    await add_contract(app, other_planner_client, other["id"], CONTRACT, embedder)
    assert len(embedder.embedded) == 2


async def test_a_document_deleted_meanwhile_leaves_no_passages(planner_client, app, event, session):
    document = (await upload(planner_client, event.id, CONTRACT, kind="contract")).json()
    await read_with(app, None, document["id"])

    async def delete():
        r = await planner_client.delete(f"/documents/{document['id']}")
        assert r.status_code == 204

    embedder = FakeEmbedder(before=delete)
    await index_document(app.state.test_sessions, embedder, uuid.UUID(document["id"]))
    assert len(embedder.embedded) == 2
    assert await passages_of(session, document["id"]) == []
    # And when it was gone before the job began.
    await index_document(app.state.test_sessions, embedder, uuid.UUID(document["id"]))


async def test_no_session_is_open_while_text_is_embedded(planner_client, app, event):
    is_open = []

    class Watched:
        """Hands out the test's sessions and counts those in use."""

        count = 0

        def __call__(self):
            self.session = app.state.test_sessions()
            return self

        async def __aenter__(self):
            self.count += 1
            return await self.session.__aenter__()

        async def __aexit__(self, *error):
            self.count -= 1
            return await self.session.__aexit__(*error)

    watched = Watched()

    async def look():
        is_open.append(watched.count)

    document = (await upload(planner_client, event.id, CONTRACT, kind="contract")).json()
    await read_with(app, None, document["id"])
    await index_document(watched, FakeEmbedder(before=look), uuid.UUID(document["id"]))
    assert is_open == [0]


async def test_without_the_model_keywords_are_ready_and_the_job_tries_again(
    planner_client, app, event, session
):
    document = (await upload(planner_client, event.id, CONTRACT, kind="contract")).json()
    await read_with(app, None, document["id"])
    embedder = FakeEmbedder(available=False)
    tools = Tools(app.state.test_sessions, app.state.storage, None, embedder)
    job = SimpleNamespace(attempts=0)
    context = SimpleNamespace(additional_context={"tools": tools}, job=job)
    with pytest.raises(EmbeddingUnavailable):
        await tasks.index_document(context, document["id"])
    waiting = await passages_of(session, document["id"])
    assert waiting and waiting[0].embedding is None
    # The last try ends quietly, and leaves the passages as they are.
    job.attempts = tasks.MAX_TRIES - 1
    await tasks.index_document(context, document["id"])
    assert [p.id for p in await passages_of(session, document["id"])] == [p.id for p in waiting]
    embedder.available = True
    await tasks.index_document(context, document["id"])
    assert {p.embedding_model for p in await passages_of(session, document["id"])} == {"fake"}


async def test_reindex_finds_what_search_does_not_know(planner_client, app, event, session):
    async def queued(model_name) -> set[str]:
        await session.execute(text("DELETE FROM procrastinate_jobs"))
        await session.commit()
        count = await queue_documents(app.state.test_sessions, model_name)
        ids = [job.args["document_id"] for job in await index_jobs(session)]
        assert len(ids) == count
        # The database may hold documents of other tests.
        return set(ids) & {unread, old, plain, ready}

    unread = (await upload(planner_client, event.id, "Not read yet", kind="note")).json()["id"]
    old = (await upload(planner_client, event.id, "From phase three", kind="note")).json()["id"]
    await read_with(app, None, old)
    plain = await add_contract(app, planner_client, event.id, "Only keywords", None)
    ready = await add_contract(app, planner_client, event.id, "With vectors", FakeEmbedder())
    assert await queued(None) == {old}
    assert await queued("fake") == {old, plain}
    assert await queued("another") == {old, plain, ready}
    await index_document(app.state.test_sessions, FakeEmbedder("another"), uuid.UUID(ready))
    assert await queued("another") == {old, plain}


async def test_the_worker_reads_and_then_indexes(real_planner, app, settings):
    event = await create_event(real_planner)
    document = (await upload(real_planner, event["id"])).json()
    try:
        await run_worker(settings, FakeModel(), FakeEmbedder(), wait=False)
        async with app.state.sessions() as session:
            found = await passages_of(session, document["id"])
            assert found and {p.embedding_model for p in found} == {"fake"}
            assert await index_jobs(session) == []
    finally:
        async with app.state.sessions() as session:
            await session.execute(text("DELETE FROM procrastinate_jobs"))
            await session.commit()
