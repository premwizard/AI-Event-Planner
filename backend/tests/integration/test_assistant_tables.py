"""The tables of search and the assistant, and what the database itself refuses."""

import uuid
from datetime import timedelta
from types import SimpleNamespace

import pytest
from alembic import command
from alembic.config import Config
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError

from app.models import (
    AssistantProposal,
    AssistantRun,
    AssistantSource,
    Document,
    DocumentPassage,
    Event,
    VendorQuote,
)
from app.models.enums import DocumentKind, ProposalKind, ProposalStatus, RunStatus
from app.models.passage import EMBEDDING_SIZE
from tests.factories import create_event


async def rows_of(client, session) -> SimpleNamespace:
    """An event with a document, a quote and a run, in the client's workspace."""
    event = await session.get(Event, uuid.UUID((await create_event(client))["id"]))
    own = {"workspace_id": event.workspace_id, "event_id": event.id}
    document = Document(
        **own,
        kind=DocumentKind.CONTRACT,
        filename="hall.txt",
        content_type="text/plain",
        size=1,
        content_hash="0" * 64,
        storage_key=str(uuid.uuid4()),
    )
    quote = VendorQuote(**own)
    run = AssistantRun(**own, request_id=uuid.uuid4(), question="When is the deposit due?")
    session.add_all([document, quote, run])
    await session.commit()
    ids = {"workspace": event.workspace_id, "event": event.id, "document": document.id}
    return SimpleNamespace(**ids, quote=quote.id, run=run.id)


def passage(rows, **changes) -> DocumentPassage:
    values = {
        "workspace_id": rows.workspace,
        "event_id": rows.event,
        "document_id": rows.document,
        "page": 1,
        "position": 0,
        "text": "The deposit is due on 1 March.",
        "text_hash": "0" * 64,
    }
    return DocumentPassage(**values | changes)


def source(rows, **changes) -> AssistantSource:
    values = {
        "workspace_id": rows.workspace,
        "run_id": rows.run,
        "document_id": rows.document,
        "page": 1,
        "number": 1,
        "quote": "The deposit is due on 1 March.",
    }
    return AssistantSource(**values | changes)


def proposal(rows, **changes) -> AssistantProposal:
    values = {
        "workspace_id": rows.workspace,
        "event_id": rows.event,
        "run_id": rows.run,
        "kind": ProposalKind.SELECT_QUOTE,
        "content": {},
        "content_hash": "0" * 64,
        "quote_id": rows.quote,
        "quote_version": 1,
    }
    return AssistantProposal(**values | changes)


def run(rows, **changes) -> AssistantRun:
    values = {
        "workspace_id": rows.workspace,
        "event_id": rows.event,
        "request_id": uuid.uuid4(),
        "question": "Who?",
    }
    return AssistantRun(**values | changes)


@pytest.fixture
async def mine(planner_client, session):
    return await rows_of(planner_client, session)


@pytest.fixture
async def theirs(other_planner_client, session):
    return await rows_of(other_planner_client, session)


@pytest.mark.parametrize(
    "make,column,other",
    [
        (passage, "event_id", "event"),
        (passage, "document_id", "document"),
        (run, "event_id", "event"),
        (source, "run_id", "run"),
        (source, "document_id", "document"),
        (proposal, "event_id", "event"),
        (proposal, "run_id", "run"),
        (proposal, "quote_id", "quote"),
    ],
)
async def test_a_row_cannot_join_two_workspaces(session, mine, theirs, make, column, other):
    session.add(make(mine, **{column: getattr(theirs, other)}))
    with pytest.raises(IntegrityError, match=f"{column}_workspace_id"):
        await session.commit()


@pytest.mark.parametrize("make", [passage, proposal])
async def test_the_same_row_twice_is_refused(session, mine, make):
    session.add_all([make(mine), make(mine)])
    with pytest.raises(IntegrityError, match="uq_"):
        await session.commit()


async def test_a_question_sent_twice_is_refused_only_in_its_own_workspace(session, mine, theirs):
    request_id = uuid.uuid4()
    session.add_all([run(mine, request_id=request_id), run(theirs, request_id=request_id)])
    await session.commit()
    session.add(run(mine, request_id=request_id))
    with pytest.raises(IntegrityError, match="uq_assistant_runs_workspace_id_request_id"):
        await session.commit()


async def test_new_rows_start_undecided(session, mine):
    made = proposal(mine)
    session.add(made)
    await session.commit()
    assert (made.status, made.decided_at) == (ProposalStatus.PENDING, None)
    # Both times are taken one after the other, so they differ by a little more or less.
    lasts = made.expires_at - made.created_at
    assert abs(lasts - timedelta(days=7)) < timedelta(minutes=1)
    assert (await session.get(AssistantRun, mine.run)).status == RunStatus.RUNNING


async def test_a_deleted_document_takes_its_words_with_it(session, mine):
    session.add_all([passage(mine), source(mine), proposal(mine)])
    await session.commit()
    await session.execute(delete(Document).where(Document.id == mine.document))
    for table, left in ((DocumentPassage, 0), (AssistantSource, 0), (AssistantProposal, 1)):
        in_workspace = table.workspace_id == mine.workspace
        assert await session.scalar(select(func.count(table.id)).where(in_workspace)) == left


async def test_a_proposal_outlives_its_quote(session, mine):
    made = proposal(mine)
    session.add(made)
    await session.commit()
    await session.execute(delete(VendorQuote).where(VendorQuote.id == mine.quote))
    await session.refresh(made)
    assert (made.quote_id, made.workspace_id) == (None, mine.workspace)


async def test_passages_are_found_by_word_and_by_vector(session, mine):
    zeros = [0.0] * (EMBEDDING_SIZE - 1)
    first, last = [1.0, *zeros], [*zeros, 1.0]
    # The first text is in full-width letters, which must be found all the same.
    session.add(passage(mine, text="Ｄｅｐｏｓｉｔ", embedding=first, embedding_model="fake"))
    session.add(passage(mine, position=1, text="जमा राशि", embedding=last, embedding_model="fake"))
    session.add(passage(mine, position=2, text="Not embedded yet"))
    await session.commit()
    own = select(DocumentPassage.position).where(DocumentPassage.event_id == mine.event)
    for word, position in (("deposit", 0), ("राशि", 1)):
        matches = DocumentPassage.search.op("@@")(func.to_tsquery("simple", word))
        assert (await session.scalars(own.where(matches))).all() == [position]
    distance = DocumentPassage.embedding.cosine_distance(last)
    nearest = own.order_by(distance.nulls_last())
    assert (await session.scalars(nearest)).all() == [1, 0, 2]


def test_the_models_match_the_migrations(migrated_database):
    config = Config("alembic.ini")
    config.attributes["database_url"] = migrated_database
    # Raises an error that names every difference.
    command.check(config)


COLUMNS = """SELECT table_name, column_name, data_type, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema = :schema ORDER BY 1, 2"""
INDEXES = """SELECT replace(indexdef, :schema || '.', '') FROM pg_indexes
    WHERE schemaname = :schema ORDER BY 1"""


async def test_the_checkpoint_tables_are_those_of_the_installed_package(session):
    steps = AsyncPostgresSaver.MIGRATIONS
    last = await session.scalar(text("SELECT max(v) FROM assistant.checkpoint_migrations"))
    assert last == len(steps) - 1, "the package has new steps, which need a migration of ours"
    # The package's own steps in a schema beside ours. The test's transaction is rolled back.
    await session.execute(text("CREATE SCHEMA package_own"))
    await session.execute(text("SET LOCAL search_path = package_own"))
    for step in steps:
        # That word is only allowed outside a transaction, and the index is the same without it.
        await session.execute(text(step.replace("CONCURRENTLY", "")))
    for query in (COLUMNS, INDEXES):
        ours, own = [
            (await session.execute(text(query), {"schema": schema})).all()
            for schema in ("assistant", "package_own")
        ]
        assert ours and ours == own
