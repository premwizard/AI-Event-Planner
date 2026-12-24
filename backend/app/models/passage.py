import uuid

from pgvector.sqlalchemy import Vector
from sqlalchemy import Computed, ForeignKeyConstraint, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

# How many numbers the embedding model gives for one text. Another size needs a migration.
EMBEDDING_SIZE = 384

# Written the way Postgres repeats it, so that `alembic check` sees no difference.
SEARCH_WORDS = "to_tsvector('simple'::regconfig, NORMALIZE(text, NFKC))"


class DocumentPassage(Base):
    """A few sentences of a document, small enough to search and to quote."""

    __tablename__ = "document_passages"
    __table_args__ = (
        # Reading a document twice can therefore never leave its passages twice.
        UniqueConstraint("document_id", "position"),
        # Both columns together, so a passage cannot belong to another workspace than its event.
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["document_id", "workspace_id"],
            ["documents.id", "documents.workspace_id"],
            ondelete="CASCADE",
        ),
        # Every search is within one event. Vectors have no index: comparing them all is exact
        # and fast enough for one event.
        Index(None, "workspace_id", "event_id"),
        Index(None, "search", postgresql_using="gin"),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    document_id: Mapped[uuid.UUID]
    page: Mapped[int]
    # Counts through the whole document, not per page.
    position: Mapped[int]
    heading: Mapped[str | None] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text)
    text_hash: Mapped[str] = mapped_column(String(64))
    # Null until the passage is embedded. Vectors of different models cannot be compared, so the
    # name of the model stays beside them.
    embedding: Mapped[list[float] | None] = mapped_column(Vector(EMBEDDING_SIZE))
    embedding_model: Mapped[str | None] = mapped_column(String(200))
    # Kept up to date by Postgres. Only used in conditions, so it is not loaded with the row.
    search: Mapped[str] = mapped_column(
        TSVECTOR, Computed(SEARCH_WORDS, persisted=True), deferred=True
    )
