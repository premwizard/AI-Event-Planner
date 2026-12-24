"""Searching the documents of one event."""

import uuid

import pytest

from app.core.errors import AppError
from app.services import search as search_service
from app.services.search import search_passages
from tests.ai.fake_embedder import FakeEmbedder
from tests.factories import create_event
from tests.quote_helpers import add_contract

CONTRACT = """PAYMENT

The advance is 1,45,000 for the hall. Saffron Table serves the dinner.

PARKING

Forty cars fit behind the house."""
OTHER_PRICE = "The advance is 1,50,000 for the lawn."
HINDI = "फूलों की सजावट मंडप में होगी।"


@pytest.fixture
async def documents(planner_client, app, event):
    embedder = app.state.embedder = FakeEmbedder()
    names = {"contract.txt": CONTRACT, "lawn.txt": OTHER_PRICE, "hindi.txt": HINDI}
    for name, words in names.items():
        await add_contract(app, planner_client, event.id, words, embedder, name)
    return embedder


async def ask(client, event_id, question) -> list[dict]:
    r = await client.get(f"/events/{event_id}/search", params={"q": question})
    assert r.status_code == 200, r.text
    return r.json()["passages"]


async def test_an_answer_names_its_place(planner_client, event, documents):
    [found] = await ask(planner_client, event.id, "Saffron")
    assert uuid.UUID(found.pop("document_id"))
    assert found.pop("quote").endswith("Saffron Table serves the dinner.")
    assert found == {"filename": "contract.txt", "page": 1, "heading": "PAYMENT"}


@pytest.mark.parametrize("available", [True, False])
@pytest.mark.parametrize(
    "question,filename",
    [
        ("Saffron Table", "contract.txt"),
        ("saff", "contract.txt"),
        ("1,45,000", "contract.txt"),
        ("1,50,000", "lawn.txt"),
        ("सजावट", "hindi.txt"),
        ("मंडप कहाँ है?", "hindi.txt"),
    ],
)
async def test_names_numbers_and_hindi_are_found(
    planner_client, event, documents, available, question, filename
):
    """By keywords alone too, which is all there is until the model is downloaded."""
    documents.available = available
    found = await ask(planner_client, event.id, question)
    assert [passage["filename"] for passage in found] == [filename]


async def test_another_word_with_the_same_meaning_is_found(planner_client, app, event):
    embedder = app.state.embedder = FakeEmbedder()
    await add_contract(app, planner_client, event.id, "Advance: half", embedder)
    assert len(await ask(planner_client, event.id, "deposit")) == 1
    assert len(await ask(planner_client, event.id, "जमा")) == 1
    # Vectors of another model say nothing about this one's.
    app.state.embedder = FakeEmbedder("another")
    assert await ask(planner_client, event.id, "deposit") == []
    app.state.embedder = None
    assert await ask(planner_client, event.id, "deposit") == []


@pytest.mark.parametrize(
    "question", ["Which fireworks are allowed?", "what is the", "?!", "' | !*"]
)
async def test_a_question_without_an_answer_finds_nothing(
    planner_client, event, documents, question
):
    assert await ask(planner_client, event.id, question) == []


@pytest.mark.parametrize("question", ["45,000", "2026-12-24", "what is the", "?!"])
async def test_only_words_are_compared_by_meaning(planner_client, event, documents, question):
    """The real model finds 45,000 much like 1,45,000."""
    before = len(documents.embedded)
    await ask(planner_client, event.id, question)
    assert len(documents.embedded) == before


async def test_half_of_the_words_are_enough(planner_client, event, documents):
    documents.available = False
    assert len(await ask(planner_client, event.id, "saffron fireworks")) == 1
    assert await ask(planner_client, event.id, "saffron fireworks laser") == []


@pytest.mark.parametrize("word", ["it's", "a'b\\", "x':* | 'hall", "hall & !", "\\", "'", ":*"])
async def test_a_word_never_acts_as_an_operator(session, word):
    """search_words removes such signs already. This holds even if it one day does not."""
    found = await search_service._by_words(session, (), [word])
    assert isinstance(found, list)
    query = await session.scalar(search_service._word_query(word))
    assert "|" not in query and "&" not in query and "!" not in query


async def test_another_event_or_workspace_is_never_searched(
    planner_client, other_planner_client, app, event, documents
):
    second = await create_event(planner_client, name="Second")
    assert await ask(planner_client, second["id"], "Saffron Table") == []
    theirs = await create_event(other_planner_client)
    assert await ask(other_planner_client, theirs["id"], "Saffron Table") == []
    path = f"/events/{event.id}/search"
    r = await other_planner_client.get(path, params={"q": "Saffron"})
    assert (r.status_code, r.json()["error"]["code"]) == (404, "event_not_found")
    # The service checks it by itself, because the assistant's tools call it directly.
    with pytest.raises(AppError):
        await search_passages(
            app.state.test_sessions, documents, uuid.uuid4(), uuid.UUID(event.id), "Saffron"
        )


async def test_at_most_six_come_back(planner_client, app, event):
    for n in range(8):
        await add_contract(app, planner_client, event.id, f"Marquee rule {n}", None)
    found = await ask(planner_client, event.id, "marquee")
    assert len({passage["document_id"] for passage in found}) == 6


async def test_the_question_is_embedded_before_a_connection_is_taken(real_planner, app):
    event = await create_event(real_planner)
    in_use = []

    async def look():
        in_use.append(app.state.engine.pool.checkedout())

    app.state.embedder = FakeEmbedder(before=look)
    assert await ask(real_planner, event["id"], "deposit") == []
    assert in_use == [0]


async def test_it_needs_a_login_and_a_real_question(client, planner_client, event):
    path = f"/events/{event.id}/search"
    assert (await client.get(path, params={"q": "deposit"})).status_code == 401
    for question in ("a", "x" * 301):
        assert (await planner_client.get(path, params={"q": question})).status_code == 422


@pytest.mark.parametrize("written", ["Rs.1,45,000", "₹1,45,000/-", "INR 1,45,000.", "(1,45,000)"])
async def test_an_amount_is_found_however_it_is_written(planner_client, app, event, written):
    await add_contract(app, planner_client, event.id, f"The hall costs {written} in all", None)
    assert len(await ask(planner_client, event.id, "1,45,000")) == 1
    for other in ("1,45,00", "11,45,000", "1,50,000", "45,000", "5,000"):
        assert await ask(planner_client, event.id, other) == []
