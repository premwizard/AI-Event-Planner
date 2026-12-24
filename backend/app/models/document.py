import uuid

from sqlalchemy import ForeignKeyConstraint, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, text_enum
from app.models.enums import DocumentKind, DocumentStatus


class Document(Base):
    """An uploaded file or pasted text. Its bytes are in file storage under storage_key."""

    __tablename__ = "documents"
    __table_args__ = (
        # Needed as the target of the two-column foreign keys of its pages and quote.
        UniqueConstraint("id", "workspace_id"),
        # Both columns together, so a document cannot belong to another workspace than its event.
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
        Index(None, "workspace_id", "event_id", "created_at", "id"),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    kind: Mapped[DocumentKind] = mapped_column(text_enum(DocumentKind, "kind"))
    filename: Mapped[str] = mapped_column(String(200))
    # Found from the content, never taken from what the browser claims.
    content_type: Mapped[str] = mapped_column(String(50))
    size: Mapped[int]
    content_hash: Mapped[str] = mapped_column(String(64))
    storage_key: Mapped[str] = mapped_column(String(100), unique=True)
    status: Mapped[DocumentStatus] = mapped_column(
        text_enum(DocumentStatus, "status"), default=DocumentStatus.QUEUED
    )
    # A code from services/document_failures.py. A queued document with one is being retried.
    failure: Mapped[str | None] = mapped_column(String(30))
    page_count: Mapped[int | None]
    # Pages that are pictures, so the planner has to look at them.
    unread_pages: Mapped[list[int]] = mapped_column(
        ARRAY(Integer), default=list, server_default="{}"
    )


class DocumentPage(Base):
    """The text of one page, kept so that every figure can be traced back to its words."""

    __tablename__ = "document_pages"
    __table_args__ = (
        UniqueConstraint("document_id", "number"),
        ForeignKeyConstraint(
            ["document_id", "workspace_id"],
            ["documents.id", "documents.workspace_id"],
            ondelete="CASCADE",
        ),
    )

    workspace_id: Mapped[uuid.UUID]
    document_id: Mapped[uuid.UUID]
    number: Mapped[int]
    text: Mapped[str] = mapped_column(Text)
