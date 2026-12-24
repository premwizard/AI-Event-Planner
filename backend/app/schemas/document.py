import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models.document import Document
from app.models.enums import DocumentKind, DocumentStatus
from app.services.document_failures import explain


class DocumentFailure(BaseModel):
    code: str
    message: str


class DocumentOut(BaseModel):
    id: uuid.UUID
    event_id: uuid.UUID
    kind: DocumentKind
    filename: str
    content_type: str
    size: int
    status: DocumentStatus
    # Also set on a queued document that is waiting for another try.
    failure: DocumentFailure | None
    page_count: int | None
    # Pages that are pictures with little or no text. What they say was not read.
    unread_pages: list[int]
    created_at: datetime
    # The quote that was read from it, once there is one.
    quote_id: uuid.UUID | None

    @classmethod
    def build(cls, document: Document, quote_id: uuid.UUID | None) -> "DocumentOut":
        waiting = document.status in (DocumentStatus.QUEUED, DocumentStatus.READING)
        message = explain(document.failure, waiting=waiting)
        return cls(
            id=document.id,
            event_id=document.event_id,
            kind=document.kind,
            filename=document.filename,
            content_type=document.content_type,
            size=document.size,
            status=document.status,
            failure=message and DocumentFailure(code=document.failure, message=message),
            page_count=document.page_count,
            unread_pages=document.unread_pages,
            created_at=document.created_at,
            quote_id=quote_id,
        )


class DocumentPageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: int
    text: str
