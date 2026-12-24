import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import ForeignKeyConstraint, Index, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, text_enum
from app.models.enums import Category, QuoteStatus, Service, TaxIncluded


class VendorQuoteItem(Base):
    """One line of a vendor quote. The category sits here because one quote can cover several."""

    __tablename__ = "vendor_quote_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["quote_id", "workspace_id"],
            ["vendor_quotes.id", "vendor_quotes.workspace_id"],
            ondelete="CASCADE",
        ),
        Index(None, "quote_id", "position"),
    )

    workspace_id: Mapped[uuid.UUID]
    quote_id: Mapped[uuid.UUID]
    position: Mapped[int]
    category: Mapped[Category | None] = mapped_column(text_enum(Category, "category"))
    service: Mapped[Service | None] = mapped_column(text_enum(Service, "service"))
    description: Mapped[str] = mapped_column(String(300))
    # Negative for a discount.
    amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    # Where the document says this: {"page", "words", "verified"}. Null for a typed line.
    source: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))


class VendorQuote(Base):
    """What a vendor offers. A draft until the planner has checked and confirmed it."""

    __tablename__ = "vendor_quotes"
    __table_args__ = (
        UniqueConstraint("id", "workspace_id"),
        # Reading a document twice can therefore never leave two quotes.
        UniqueConstraint("document_id"),
        # The same request sent twice can never leave two quotes. Per workspace, so that
        # another one's id says nothing.
        UniqueConstraint("workspace_id", "request_id"),
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
        # A confirmed quote outlives its file. Only the link is cleared, never the workspace.
        ForeignKeyConstraint(
            ["document_id", "workspace_id"],
            ["documents.id", "documents.workspace_id"],
            ondelete="SET NULL (document_id)",
        ),
        Index(None, "workspace_id", "event_id", "created_at", "id"),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    document_id: Mapped[uuid.UUID | None]
    vendor_name: Mapped[str] = mapped_column(String(200), default="")
    status: Mapped[QuoteStatus] = mapped_column(
        text_enum(QuoteStatus, "status"), default=QuoteStatus.DRAFT
    )
    # The planner's choice. Only confirmed quotes can be chosen.
    selected: Mapped[bool] = mapped_column(default=False)
    total: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    tax_included: Mapped[TaxIncluded] = mapped_column(
        text_enum(TaxIncluded, "tax_included"), default=TaxIncluded.UNKNOWN
    )
    tax_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    deposit: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    expires_on: Mapped[date | None]
    # Goes up with every change to the quote, so that an outdated form cannot undo one.
    version: Mapped[int] = mapped_column(default=1, server_default="1")
    # Made by the browser that sent the quote. Null for a quote that was read or sent without.
    request_id: Mapped[uuid.UUID | None]
    # As written in the quote, to warn when it is not the workspace's own. Null when none is named.
    currency: Mapped[str | None] = mapped_column(String(3))
    terms: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    # Field name to {"page", "words", "verified"}.
    sources: Mapped[dict] = mapped_column(JSONB, default=dict)

    # One extra query for a whole page of quotes, never one per quote.
    items: Mapped[list[VendorQuoteItem]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", order_by=VendorQuoteItem.position
    )
