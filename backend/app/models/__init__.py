"""Import every model module here so that migrations can see its tables."""

from app.models.base import Base
from app.models.client_quote import ClientQuote, PriceOverride
from app.models.event import Event, EventCost, EventTask
from app.models.user import LoginSession, User
from app.models.workspace import Workspace

__all__ = [
    "Base",
    "ClientQuote",
    "Event",
    "EventCost",
    "EventTask",
    "LoginSession",
    "PriceOverride",
    "User",
    "Workspace",
]
