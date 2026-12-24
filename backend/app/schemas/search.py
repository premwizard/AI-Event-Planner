"""Response shapes for searching the documents of an event."""

import uuid
from typing import Annotated

from pydantic import BaseModel, StringConstraints

from app.schemas.fields import Cleaned

SearchText = Annotated[str, StringConstraints(min_length=2, max_length=300), Cleaned]


class SourceOut(BaseModel):
    """A passage of a document, and where it is."""

    document_id: uuid.UUID
    filename: str
    page: int
    heading: str | None
    quote: str


class SearchOut(BaseModel):
    # The best match first. Empty when nothing fits well enough.
    passages: list[SourceOut]
