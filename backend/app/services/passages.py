"""Cuts the text of a document into passages and saves them with their vectors, for search.

It may run twice: a document that is already done is left alone.
"""

import asyncio
import hashlib
import uuid
from functools import partial

from sqlalchemy import delete, exists, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.chunking import Chunk, chunk_pages
from app.ai.embedding import Embedder, EmbeddingUnavailable
from app.models.document import Document, DocumentPage
from app.models.event import Event
from app.models.passage import DocumentPassage
from app.services.document_text import PageText

# The model reads 128 tokens and ignores the rest, so this leaves a little room.
MAX_TOKENS, OVERLAP_TOKENS = 110, 20
# Without a model there is nothing to count tokens with.
MAX_CHARACTERS, OVERLAP_CHARACTERS = 400, 80

Vectors = dict[str, list[float]]


async def index_document(
    sessions: async_sessionmaker[AsyncSession], embedder: Embedder | None, document_id: uuid.UUID
) -> None:
    """Raises EmbeddingUnavailable when the vectors are missing. Keywords find the passages then."""
    async with sessions() as session:
        document = await session.get(Document, document_id)
        if document is None or await _is_done(session, document, embedder):
            return
        pages = await _pages(session, document)
        has_passages = await _is_done(session, document, None)

    unavailable = False
    chunks, vectors = [], {}
    if embedder is not None:
        try:
            chunks, vectors = await _with_vectors(sessions, embedder, document, pages)
        except EmbeddingUnavailable:
            unavailable = True
    if unavailable and has_passages:
        # From an earlier try or another model. Keywords find them as they are.
        raise EmbeddingUnavailable
    if embedder is None or unavailable:
        cut = partial(chunk_pages, max_size=MAX_CHARACTERS, overlap=OVERLAP_CHARACTERS)
        chunks = await asyncio.to_thread(cut, pages)
    await _save(sessions, document, chunks, vectors, embedder)
    if unavailable:
        raise EmbeddingUnavailable


def without_passages(model_name: str | None):
    """Condition for documents that search does not know, or not by this model's vectors."""
    has_passages = exists().where(DocumentPassage.document_id == Document.id)
    if model_name is None:
        return ~has_passages
    other = DocumentPassage.embedding_model.is_distinct_from(model_name)
    return ~has_passages | has_passages.where(other)


async def _is_done(session: AsyncSession, document: Document, embedder: Embedder | None) -> bool:
    model_name = embedder.model_name if embedder else None
    query = select(Document.id).where(Document.id == document.id, without_passages(model_name))
    return await session.scalar(query) is None


async def _pages(session: AsyncSession, document: Document) -> list[PageText]:
    query = (
        select(DocumentPage.number, DocumentPage.text)
        .where(
            DocumentPage.workspace_id == document.workspace_id,
            DocumentPage.document_id == document.id,
        )
        .order_by(DocumentPage.number)
    )
    return [PageText(number, text) for number, text in await session.execute(query)]


def _hash(chunk: Chunk) -> str:
    """Of exactly what is embedded, so that equal hashes mean equal vectors."""
    return hashlib.sha256(chunk.text_with_heading.encode()).hexdigest()


async def _with_vectors(
    sessions: async_sessionmaker[AsyncSession],
    embedder: Embedder,
    document: Document,
    pages: list[PageText],
) -> tuple[list[Chunk], Vectors]:
    """The vectors by text hash. No session is open while the model works."""
    cut = partial(chunk_pages, max_size=MAX_TOKENS, overlap=OVERLAP_TOKENS)
    chunks = await asyncio.to_thread(cut, pages, measure=embedder.count_tokens)
    texts = {_hash(chunk): chunk.text_with_heading for chunk in chunks}
    async with sessions() as session:
        # Only from the same workspace: nothing may show that another one has the same text.
        query = select(DocumentPassage.text_hash, DocumentPassage.embedding).where(
            DocumentPassage.workspace_id == document.workspace_id,
            DocumentPassage.embedding_model == embedder.model_name,
            DocumentPassage.text_hash.in_(texts),
        )
        vectors = {hash_: vector for hash_, vector in await session.execute(query)}
    new = [hash_ for hash_ in texts if hash_ not in vectors]
    made = await embedder.passages([texts[hash_] for hash_ in new])
    return chunks, vectors | dict(zip(new, made, strict=True))


async def _save(
    sessions: async_sessionmaker[AsyncSession],
    document: Document,
    chunks: list[Chunk],
    vectors: Vectors,
    embedder: Embedder | None,
) -> None:
    """Replaces the passages, unless the document was deleted meanwhile."""
    async with sessions() as session:
        # The event first, as everywhere. These locks only keep the two from being deleted.
        for table, id_ in ((Event, document.event_id), (Document, document.id)):
            query = select(table.id).where(table.id == id_)
            if await session.scalar(query.with_for_update(read=True, key_share=True)) is None:
                return
        await session.execute(
            delete(DocumentPassage).where(
                DocumentPassage.workspace_id == document.workspace_id,
                DocumentPassage.document_id == document.id,
            )
        )
        for chunk in chunks:
            vector = vectors.get(hash_ := _hash(chunk))
            passage = DocumentPassage(
                workspace_id=document.workspace_id,
                event_id=document.event_id,
                document_id=document.id,
                page=chunk.page,
                position=chunk.position,
                heading=chunk.heading,
                text=chunk.text,
                text_hash=hash_,
                embedding=vector,
                embedding_model=embedder.model_name if embedder and vector is not None else None,
            )
            session.add(passage)
        await session.commit()
