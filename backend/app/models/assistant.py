import uuid
from datetime import datetime, timedelta

from sqlalchemy import (
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, text_enum, utc_now
from app.models.enums import ProposalKind, ProposalStatus, RunStatus

PROPOSAL_LASTS = timedelta(days=7)


class AssistantRun(Base):
    """One question about an event and its answer."""

    __tablename__ = "assistant_runs"
    __table_args__ = (
        # Needed as the target of the two-column foreign keys of its sources and proposals.
        UniqueConstraint("id", "workspace_id"),
        # The same question sent twice is answered once.
        UniqueConstraint("workspace_id", "request_id"),
        # Both columns together, so a run cannot belong to another workspace than its event.
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
        # The latest questions of one event.
        Index(None, "workspace_id", "event_id", "created_at", "id"),
        # For the hourly cleanup of all workspaces. Nearly every run is over, so it stays small.
        Index(
            "ix_assistant_runs_open",
            "created_at",
            postgresql_where=text("status IN ('running', 'waiting')"),
        ),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    # Made by the browser that sent the question.
    request_id: Mapped[uuid.UUID]
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str | None] = mapped_column(Text)
    status: Mapped[RunStatus] = mapped_column(
        text_enum(RunStatus, "status"), default=RunStatus.RUNNING
    )
    # A code, such as ai_busy. Its message is written where the run is shown.
    failure: Mapped[str | None] = mapped_column(String(30))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, server_default=func.now()
    )


class AssistantSource(Base):
    """A passage that an answer refers to by its number. The words are copied, because the
    passages are made again when a document is read again."""

    __tablename__ = "assistant_sources"
    __table_args__ = (
        ForeignKeyConstraint(
            ["run_id", "workspace_id"],
            ["assistant_runs.id", "assistant_runs.workspace_id"],
            ondelete="CASCADE",
        ),
        # A deleted document takes its words with it.
        ForeignKeyConstraint(
            ["document_id", "workspace_id"],
            ["documents.id", "documents.workspace_id"],
            ondelete="CASCADE",
        ),
        Index(None, "run_id", "number"),
        # For deleting a document.
        Index(None, "document_id"),
    )

    workspace_id: Mapped[uuid.UUID]
    run_id: Mapped[uuid.UUID]
    document_id: Mapped[uuid.UUID]
    page: Mapped[int]
    # As in the answer: 1 for [1].
    number: Mapped[int]
    quote: Mapped[str] = mapped_column(Text)


class AssistantProposal(Base):
    """A change the assistant suggests. Nothing happens until the planner approves it."""

    __tablename__ = "assistant_proposals"
    __table_args__ = (
        # The same suggestion made twice in one run is shown once.
        UniqueConstraint("run_id", "kind", "content_hash"),
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["run_id", "workspace_id"],
            ["assistant_runs.id", "assistant_runs.workspace_id"],
            ondelete="CASCADE",
        ),
        # A decided proposal outlives its quote. Only the link is cleared, never the workspace.
        ForeignKeyConstraint(
            ["quote_id", "workspace_id"],
            ["vendor_quotes.id", "vendor_quotes.workspace_id"],
            ondelete="SET NULL (quote_id)",
        ),
        # For deleting an event, and for deleting a quote.
        Index(None, "workspace_id", "event_id"),
        Index(None, "quote_id"),
        # For the hourly cleanup, like the one above.
        Index(
            "ix_assistant_proposals_pending",
            "expires_at",
            postgresql_where=text("status = 'pending'"),
        ),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    run_id: Mapped[uuid.UUID]
    kind: Mapped[ProposalKind] = mapped_column(text_enum(ProposalKind, "kind"))
    # One of the content shapes in schemas/assistant.py, by kind.
    content: Mapped[dict] = mapped_column(JSONB)
    content_hash: Mapped[str] = mapped_column(String(64))
    # Only for choosing a quote: which one, and the version of it that was looked at.
    quote_id: Mapped[uuid.UUID | None]
    quote_version: Mapped[int | None]
    status: Mapped[ProposalStatus] = mapped_column(
        text_enum(ProposalStatus, "status"), default=ProposalStatus.PENDING
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: utc_now() + PROPOSAL_LASTS
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
