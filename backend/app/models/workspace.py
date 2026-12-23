import uuid
from decimal import Decimal

from sqlalchemy import Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, text_enum
from app.models.enums import ChargeKind


class Workspace(Base):
    """One planner's business. Every other table hangs off it."""

    __tablename__ = "workspaces"

    # Unique, so one login cannot end up with two workspaces even under concurrent requests.
    owner_user_id: Mapped[uuid.UUID] = mapped_column(unique=True)
    business_name: Mapped[str] = mapped_column(String(120))
    currency: Mapped[str] = mapped_column(String(3))
    charge_kind: Mapped[ChargeKind] = mapped_column(
        text_enum(ChargeKind, "charge_kind"), default=ChargeKind.MARKUP
    )
    # A percentage, or an amount of money when the charge is a flat fee.
    charge_value: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("20"))
    yearly_increase: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("0"))
    client_tax_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("0"))
