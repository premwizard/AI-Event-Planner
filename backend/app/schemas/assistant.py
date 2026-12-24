"""Request and response shapes for the assistant and the changes it proposes."""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    PlainSerializer,
    StrictInt,
    StringConstraints,
    WithJsonSchema,
)

from app.models.enums import ProposalKind, ProposalStatus, RunStatus, Service
from app.schemas.fields import Cleaned, Day, Money, Name
from app.schemas.search import SourceOut
from app.schemas.workspace import Currency

# Read and sent back as the same text, so that both directions have one shape.
MoneyText = Annotated[
    Money,
    PlainSerializer(lambda value: f"{value:.2f}", return_type=str),
    WithJsonSchema({"type": "string"}),
]


class ProposalContent(BaseModel):
    """Extra fields are refused, so a content can only ever be read as its own kind."""

    model_config = ConfigDict(extra="forbid")


class TaskContent(ProposalContent):
    title: Name
    due_date: Day | None


class MessageContent(ProposalContent):
    recipient: Name
    body: Annotated[str, StringConstraints(min_length=1, max_length=4000), Cleaned]


class QuoteContent(ProposalContent):
    """Filled in from the database, never by the model."""

    quote_id: uuid.UUID
    vendor_name: str
    total: MoneyText
    currency: Currency
    # Services another chosen vendor is already paid for. Worked out again on each read.
    paid_twice: list[Service]


AnyContent = TaskContent | MessageContent | QuoteContent

# Which content belongs to which kind of proposal.
CONTENT_OF = {
    ProposalKind.ADD_TASK: TaskContent,
    ProposalKind.MESSAGE_DRAFT: MessageContent,
    ProposalKind.SELECT_QUOTE: QuoteContent,
}


class QuestionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: Annotated[str, StringConstraints(min_length=1, max_length=1000), Cleaned]
    # Made by the browser, so that sending it again after a lost reply asks nothing twice.
    request_id: uuid.UUID


class ApprovalIn(BaseModel):
    """What the planner saw and maybe edited. Exactly this is saved."""

    model_config = ConfigDict(extra="forbid")

    content: AnyContent
    # The version of the quote on the screen. Null for everything else.
    quote_version: StrictInt | None = None


class ProposalOut(BaseModel):
    id: uuid.UUID
    kind: ProposalKind
    content: AnyContent
    quote_version: int | None
    status: ProposalStatus
    expires_at: datetime


class RunFailure(BaseModel):
    code: str
    message: str


class RunOut(BaseModel):
    id: uuid.UUID
    question: str
    answer: str | None
    status: RunStatus
    failure: RunFailure | None
    # In the order of their numbers in the answer: the first one is [1].
    sources: list[SourceOut]
    proposals: list[ProposalOut]
    created_at: datetime


class AssistantOut(BaseModel):
    # False without an AI key. Search works all the same.
    ready: bool
    # Documents of the event that can be searched.
    documents: int
    # The latest 30, oldest first.
    runs: list[RunOut]
