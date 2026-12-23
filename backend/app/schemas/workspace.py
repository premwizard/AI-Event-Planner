"""Request and response shapes for workspaces.

Limits: markup 0 to 1000 percent, percent fee 0 to 100 percent, flat fee 0 to
9999999999.99, yearly increase and client tax rate 0 to 100 percent.
"""

import uuid
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints

from app.models.enums import ChargeKind
from app.schemas.fields import ChargeValue, Rate, TwoPlaces

# Control characters are refused; Postgres cannot store the zero byte at all.
BusinessName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=120, pattern=r"^[^\x00-\x1f\x7f]*$"
    ),
]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]


class WorkspaceCreate(BaseModel):
    # Unknown fields are refused, so a client cannot believe it set something it did not.
    model_config = ConfigDict(extra="forbid")

    business_name: BusinessName
    currency: Currency
    charge_kind: ChargeKind = ChargeKind.MARKUP
    charge_value: ChargeValue = Decimal("20")
    yearly_increase: Rate = Decimal("0")
    client_tax_rate: Rate = Decimal("0")


class WorkspaceUpdate(BaseModel):
    """Only the fields sent are changed. Currency is absent because it is fixed."""

    model_config = ConfigDict(extra="forbid")

    # Defaults are never validated, so a field may be left out but not sent as null.
    business_name: BusinessName = None
    charge_kind: ChargeKind = None
    charge_value: ChargeValue = None
    yearly_increase: Rate = None
    client_tax_rate: Rate = None


class WorkspaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_name: str
    currency: str
    charge_kind: ChargeKind
    charge_value: TwoPlaces
    yearly_increase: TwoPlaces
    client_tax_rate: TwoPlaces
