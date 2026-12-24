"""Import every model module here so that migrations can see its tables."""

from app.models.assistant import AssistantProposal, AssistantRun, AssistantSource
from app.models.base import Base
from app.models.client_quote import ClientQuote, PriceOverride
from app.models.document import Document, DocumentPage
from app.models.event import Event, EventCost, EventTask
from app.models.passage import DocumentPassage
from app.models.usage import UsageCount
from app.models.user import LoginSession, User
from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from app.models.workspace import Workspace

__all__ = [
    "AssistantProposal",
    "AssistantRun",
    "AssistantSource",
    "Base",
    "ClientQuote",
    "Document",
    "DocumentPage",
    "DocumentPassage",
    "Event",
    "EventCost",
    "EventTask",
    "LoginSession",
    "PriceOverride",
    "UsageCount",
    "User",
    "VendorQuote",
    "VendorQuoteItem",
    "Workspace",
]
