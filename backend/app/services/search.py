"""Finds the passages of one event's documents that fit a question, by meaning and by words."""

import re
import uuid
from dataclasses import dataclass

from sqlalchemy import ColumnElement, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.embedding import Embedder, EmbeddingUnavailable
from app.ai.search_ranking import Hit, merge_results
from app.ai.search_words import search_words
from app.models.document import Document
from app.models.passage import DocumentPassage
from app.services.events import get_event

# Below these a passage counts as not found. With evals/assistant, 0.28 finds the right page for
# 27 of 30 questions and 0.40 for 21. But 10 of 12 questions without an answer find something
# too, and no minimum tells them apart: whoever reads the passages has to judge.
MIN_SIMILARITY = 0.28
# The part of the question's words that a passage must have.
MIN_COVERAGE = 0.5
# How many hits of each search are merged.
CANDIDATES = 20


@dataclass(frozen=True)
class FoundPassage:
    id: uuid.UUID
    document_id: uuid.UUID
    filename: str
    page: int
    heading: str | None
    text: str


async def search_passages(
    sessions: async_sessionmaker[AsyncSession],
    embedder: Embedder | None,
    workspace_id: uuid.UUID,
    event_id: uuid.UUID,
    question: str,
    limit: int = 6,
) -> list[FoundPassage]:
    """The best first. Empty when nothing fits well enough."""
    words = search_words(question)
    # Signs, or "what is the", ask for nothing but would still resemble something. An amount
    # resembles every other amount, so numbers alone are only looked up as they are.
    has_meaning = any(not word[0].isdigit() for word in words)
    # Before the session opens, so that no connection waits for the model.
    vector = await _vector(embedder, question) if has_meaning else None
    # Every query below has these two.
    mine = (DocumentPassage.workspace_id == workspace_id, DocumentPassage.event_id == event_id)
    async with sessions() as session:
        await get_event(session, workspace_id, event_id)
        by_meaning = []
        if embedder is not None and vector is not None:
            by_meaning = await _by_meaning(session, mine, embedder.model_name, vector)
        ranked = merge_results(
            by_meaning,
            await _by_words(session, mine, words),
            min_similarity=MIN_SIMILARITY,
            min_coverage=MIN_COVERAGE,
            limit=limit,
        )
        return await _load(session, mine, [hit.id for hit in ranked])


async def _vector(embedder: Embedder | None, question: str) -> list[float] | None:
    if embedder is None:
        return None
    try:
        return await embedder.question(question)
    except EmbeddingUnavailable:
        # Not downloaded yet, for example. Keywords still work.
        return None


async def _by_meaning(
    session: AsyncSession, mine: tuple, model_name: str, vector: list[float]
) -> list[Hit]:
    distance = DocumentPassage.embedding.cosine_distance(vector)
    query = (
        select(DocumentPassage.id, 1 - distance)
        # Vectors of different models cannot be compared.
        .where(*mine, DocumentPassage.embedding_model == model_name)
        .order_by(distance, DocumentPassage.id)
        .limit(CANDIDATES)
    )
    return [Hit(id_, similarity) for id_, similarity in await session.execute(query)]


def _has_word(word: str) -> ColumnElement[bool]:
    if word[0].isdigit():
        # Looked for in the text itself, because Postgres takes numbers apart: "45,000" would be
        # found in "1,45,000", and "5,000" not in "Rs.5,000". It must stand there whole.
        whole = rf"(?<!\d)(?<!\d[.,]){re.escape(word)}(?!\d)(?![.,]\d)"
        return DocumentPassage.text.op("~*")(whole)
    return DocumentPassage.search.op("@@")(_word_query(word))


def _word_query(word: str) -> ColumnElement:
    # The beginning of a word is enough. In quotes nothing in it can act as an operator.
    escaped = word.replace("\\", "\\\\").replace("'", "''")
    return func.to_tsquery("simple", f"'{escaped}':*")


async def _by_words(session: AsyncSession, mine: tuple, words: list[str]) -> list[Hit]:
    if not words:
        return []
    matches = [_has_word(word) for word in words]
    found = sum(case((match, 1), else_=0) for match in matches)
    query = (
        select(DocumentPassage.id, found)
        .where(*mine, or_(*matches))
        .order_by(found.desc(), DocumentPassage.id)
        .limit(CANDIDATES)
    )
    return [Hit(id_, count / len(words)) for id_, count in await session.execute(query)]


async def _load(session: AsyncSession, mine: tuple, ids: list[uuid.UUID]) -> list[FoundPassage]:
    query = (
        select(
            DocumentPassage.id,
            DocumentPassage.document_id,
            Document.filename,
            DocumentPassage.page,
            DocumentPassage.heading,
            DocumentPassage.text,
        )
        .join(Document, Document.id == DocumentPassage.document_id)
        .where(*mine, DocumentPassage.id.in_(ids))
    )
    found = {row.id: FoundPassage(*row) for row in await session.execute(query)}
    # One may have been deleted since the search a moment ago.
    return [found[id_] for id_ in ids if id_ in found]
