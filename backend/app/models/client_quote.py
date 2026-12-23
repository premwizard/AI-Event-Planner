import uuid
from decimal import Decimal

from sqlalchemy import ForeignKeyConstraint, Numeric, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, text_enum
from app.models.enums import Category


class PriceOverride(Base):
    """An amount the planner typed in for one category. Zero means it is free."""

    __tablename__ = "price_overrides"
    __table_args__ = (
        UniqueConstraint("event_id", "category"),
        # Both columns together, so a row cannot belong to another workspace than its event.
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    category: Mapped[Category] = mapped_column(text_enum(Category, "category"))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))


class ClientQuote(Base):
    """A price as it was offered to the client. Rows are added, never changed."""

    __tablename__ = "client_quotes"
    __table_args__ = (
        UniqueConstraint("event_id", "version"),
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    version: Mapped[int]
    total: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    # The QuoteSnapshot schema as JSON, so later edits to the event cannot reach it.
    snapshot: Mapped[dict] = mapped_column(JSONB)
