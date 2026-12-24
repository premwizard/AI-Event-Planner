"""Asks questions about invented documents and compares what comes back with the known pages.

    uv run python -m evals.assistant.run                  # the search, then real answers
    uv run python -m evals.assistant.run --search-only    # needs no AI key

It cuts, embeds and searches with the application's own code, so it needs a Postgres database with
pgvector: TEST_DATABASE_URL, the one the tests use. Its tables are brought up to date, and every
row it adds is rolled back. It also needs EMBEDDING_MODEL, already downloaded to EMBEDDING_FOLDER.
The answers need AI_MODEL and AI_API_KEY and use some of the free requests. The documents start as
page texts, so reading PDFs is not part of it.

Run it after changing the embedding model, the size of passages, a minimum in search.py, the AI
model or the assistant's instructions.
"""

import argparse
import asyncio
import sys
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import date
from unittest.mock import patch

from alembic import command
from alembic.config import Config
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.embedding import Embedder, EmbeddingUnavailable, build_embedder
from app.ai.models import build_model
from app.core.database import create_engine, create_session_factory
from app.core.event_loop import new_event_loop
from app.core.settings import Settings
from app.models.document import Document, DocumentPage
from app.models.enums import ChargeKind, DocumentKind, DocumentStatus, EventType
from app.models.event import Event
from app.models.passage import DocumentPassage
from app.models.user import User
from app.models.workspace import Workspace
from app.services import search
from app.services.passages import index_document
from evals.assistant.answers import ask_all, print_answers
from evals.assistant.documents import DOCUMENTS
from evals.assistant.report import Answer, Scored, print_report
from evals.assistant.samples import ANSWERED, UNANSWERED, Question
from tests.database_guard import require_test_database

# No similarity is above 1, so with the last one only words count.
WORDS_ALONE = 2.0
MINIMUMS = (0.20, 0.24, 0.28, 0.32, 0.36, 0.40, WORDS_ALONE)

Sessions = async_sessionmaker[AsyncSession]


class Environment(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    test_database_url: str = ""


@dataclass(frozen=True)
class Place:
    workspace_id: uuid.UUID
    event_id: uuid.UUID


async def add_documents(sessions: Sessions, embedder: Embedder) -> Place:
    """One event with all documents, ready to be searched."""
    ids = []
    async with sessions() as session:
        user = User(id=uuid.uuid4(), email=f"{uuid.uuid4()}@example.test", password_hash="none")
        workspace = Workspace(
            id=uuid.uuid4(), owner_user_id=user.id, business_name="Evaluation", currency="INR"
        )
        session.add_all([user, workspace])
        await session.flush()
        event = Event(
            id=uuid.uuid4(),
            workspace_id=workspace.id,
            name="Nila and Kabir",
            client_name="Nila",
            event_type=EventType.WEDDING,
            guest_count=400,
            event_date=date(2027, 2, 14),
            needed_categories=[],
            charge_kind=ChargeKind.MARKUP,
            charge_value=20,
        )
        session.add(event)
        await session.flush()
        for filename, pages in DOCUMENTS.items():
            document = Document(
                id=uuid.uuid4(),
                workspace_id=workspace.id,
                event_id=event.id,
                kind=DocumentKind.CONTRACT,
                filename=filename,
                content_type="text/plain",
                size=1,
                content_hash=uuid.uuid4().hex,
                storage_key=uuid.uuid4().hex,
                status=DocumentStatus.READY,
                page_count=len(pages),
            )
            session.add(document)
            await session.flush()
            for number, text in enumerate(pages, 1):
                page = DocumentPage(
                    workspace_id=workspace.id, document_id=document.id, number=number, text=text
                )
                session.add(page)
            ids.append(document.id)
        await session.commit()
    for document_id in ids:
        await index_document(sessions, embedder, document_id)
    return Place(workspace.id, event.id)


async def ask(
    sessions: Sessions, embedder: Embedder, place: Place, question: Question, minimums=MINIMUMS
) -> Answer:
    found = {}
    for minimum in {*minimums, search.MIN_SIMILARITY}:
        with patch.object(search, "MIN_SIMILARITY", minimum):
            found[minimum] = await search.search_passages(
                sessions, embedder, place.workspace_id, place.event_id, question.text
            )
    # The search does not tell its scores, so its own query for them is asked once more.
    mine = (
        DocumentPassage.workspace_id == place.workspace_id,
        DocumentPassage.event_id == place.event_id,
    )
    vector = await embedder.question(question.text)
    async with sessions() as session:
        hits = await search._by_meaning(session, mine, embedder.model_name, vector)
        passages = await search._load(session, mine, [hit.id for hit in hits])
    scores = {hit.id: hit.score for hit in hits}
    return Answer(question, found, [Scored(scores[each.id], each) for each in passages])


async def measure(sessions: Sessions, embedder: Embedder) -> list[Answer]:
    place = await add_documents(sessions, embedder)
    questions = (*ANSWERED, *UNANSWERED)
    return [await ask(sessions, embedder, place, question) for question in questions]


@asynccontextmanager
async def rolled_back(settings: Settings) -> AsyncIterator[Sessions]:
    """Sessions whose commits only release a savepoint, so that nothing stays behind."""
    engine = create_engine(settings)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            sessions = create_session_factory(connection, settings)
            sessions.configure(join_transaction_mode="create_savepoint")
            try:
                yield sessions
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


async def run(settings: Settings, embedder: Embedder, model=None) -> int:
    """Without a model only the search is checked. 1 when an answer was wrong."""
    try:
        async with rolled_back(settings) as sessions:
            answers = await measure(sessions, embedder)
        print_report(answers, search.MIN_SIMILARITY, MINIMUMS)
        if model is None:
            return 0
        async with rolled_back(settings) as sessions:
            place = await add_documents(sessions, embedder)
            judged = await ask_all(sessions, embedder, place.workspace_id, place.event_id, model)
    except EmbeddingUnavailable:
        print("The embedding model is not in EMBEDDING_FOLDER. Start the worker once to fetch it.")
        return 2
    return print_answers(judged)


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--search-only", action="store_true", help="check only what is found")
    search_only = parser.parse_args().search_only
    url = Environment().test_database_url
    if not url:
        print("Set TEST_DATABASE_URL first. The name of the database must end in _test.")
        return 2
    # This script answers no browser, but the setting is required.
    settings = Settings(database_url=require_test_database(url), cors_origins=["none"])
    model = None if search_only else build_model(settings)
    if model is None and not search_only:
        print("Set AI_MODEL and AI_API_KEY in backend/.env first, or use --search-only.")
        return 2
    embedder = build_embedder(settings, may_download=False)
    if embedder is None:
        print("Set EMBEDDING_MODEL first, as in .env.example.")
        return 2
    config = Config("alembic.ini")
    config.attributes["database_url"] = settings.database_url
    command.upgrade(config, "head")
    with asyncio.Runner(loop_factory=new_event_loop) as runner:
        return runner.run(run(settings, embedder, model))


if __name__ == "__main__":
    sys.exit(main())
