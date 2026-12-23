import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import (
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, text_enum
from app.models.enums import Category, ChargeKind, EventType, Stage


class EventCost(Base):
    """What one category of an event really cost."""

    __tablename__ = "event_costs"
    __table_args__ = (
        UniqueConstraint("event_id", "category"),
        # Both columns together, so a cost cannot belong to another workspace than its event.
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


class EventTask(Base):
    """One thing to do for an event, filed under the stage it belongs to."""

    __tablename__ = "event_tasks"
    __table_args__ = (
        ForeignKeyConstraint(
            ["event_id", "workspace_id"],
            ["events.id", "events.workspace_id"],
            ondelete="CASCADE",
        ),
        # The task list of one event, in the order the pages are read.
        Index(None, "workspace_id", "event_id", "created_at", "id"),
    )

    workspace_id: Mapped[uuid.UUID]
    event_id: Mapped[uuid.UUID]
    stage: Mapped[Stage] = mapped_column(text_enum(Stage, "stage"))
    title: Mapped[str] = mapped_column(String(200))
    due_date: Mapped[date | None]
    done: Mapped[bool] = mapped_column(default=False)


class Event(Base):
    __tablename__ = "events"
    __table_args__ = (
        # Needed as the target of the two-column foreign key above.
        UniqueConstraint("id", "workspace_id"),
        # The list, the list filtered by stage, and the search for similar past events.
        Index(None, "workspace_id", "created_at", "id"),
        Index(None, "workspace_id", "stage", "created_at", "id"),
        Index(None, "workspace_id", "event_type", "stage", "guest_count"),
        # The past-event list, which is ordered by event date.
        Index(None, "workspace_id", "stage", "event_date", "id"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    client_name: Mapped[str] = mapped_column(String(200))
    event_type: Mapped[EventType] = mapped_column(text_enum(EventType, "event_type"))
    guest_count: Mapped[int]
    event_date: Mapped[date]
    stage: Mapped[Stage] = mapped_column(text_enum(Stage, "stage"), default=Stage.INQUIRY)
    # Plain text values of Category; the request schemas are what restrict them.
    needed_categories: Mapped[list[str]] = mapped_column(ARRAY(String(20)))
    charge_kind: Mapped[ChargeKind] = mapped_column(text_enum(ChargeKind, "charge_kind"))
    charge_value: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    charged_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))

    # Loaded with one extra query for a whole page of events, never one per event.
    cost_rows: Mapped[list[EventCost]] = relationship(lazy="selectin", cascade="all, delete-orphan")

    @property
    def costs(self) -> dict[Category, Decimal]:
        return {row.category: row.amount for row in self.cost_rows}
