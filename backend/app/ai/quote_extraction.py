"""Asks the model what a quote says. What it answers is checked in services/quote_drafts.py."""

import secrets

from langchain_core.exceptions import OutputParserException
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from langsmith import tracing_context
from pydantic import BaseModel, ValidationError

from app.ai.models import AIError, explain_failure
from app.ai.prompts import READ_QUOTE
from app.models.enums import Category, Service, TaxIncluded
from app.services.document_failures import AI_TOO_LONG, AI_UNREADABLE
from app.services.document_text import PageText

# Longer than any real quote. More would use up a free allowance on one file.
MAX_CHARACTERS = 120_000
TRIES = 2


class Found(BaseModel):
    """A fact and where it stands. Values stay text here: code reads them, not the model."""

    value: str
    page: int
    words: str


class FoundItem(BaseModel):
    description: str
    category: Category | None = None
    service: Service | None = None
    amount: str | None = None
    quantity: str | None = None
    unit_price: str | None = None
    page: int
    words: str


class FoundTax(BaseModel):
    included: TaxIncluded
    page: int
    words: str


class QuoteReading(BaseModel):
    """Everything the model may answer. It has no tools, so an answer is all it can give."""

    vendor_name: Found | None = None
    currency: Found | None = None
    items: list[FoundItem] = []
    total: Found | None = None
    tax: FoundTax | None = None
    tax_amount: Found | None = None
    deposit: Found | None = None
    expires_on: Found | None = None
    terms: list[Found] = []


def _messages(pages: list[PageText]) -> list:
    # A tag the document cannot know, so its text cannot pretend to end early.
    tag = f"document-{secrets.token_hex(4)}"
    text = "\n".join(f'<page number="{page.number}">\n{page.text}\n</page>' for page in pages)
    return [SystemMessage(READ_QUOTE), HumanMessage(f"<{tag}>\n{text}\n</{tag}>")]


def _was_cut_off(answer: dict) -> bool:
    """The parser repairs an answer that stopped halfway, which would silently lose facts."""
    ending = getattr(answer.get("raw"), "response_metadata", {})
    reasons = ("normalized_finish_reason", "finish_reason", "stop_reason")
    return any(str(ending.get(name)).lower() in ("length", "max_tokens") for name in reasons)


async def extract_quote(model: BaseChatModel, pages: list[PageText]) -> QuoteReading:
    """Raises AIError when there is no usable answer."""
    if sum(len(page.text) for page in pages) > MAX_CHARACTERS:
        raise AIError(AI_TOO_LONG)
    reader = model.with_structured_output(QuoteReading, include_raw=True)
    for _ in range(TRIES):
        try:
            # Tracing would send the quote to another service, whatever the environment says.
            with tracing_context(enabled=False):
                answer = await reader.ainvoke(_messages(pages))
        except (OutputParserException, ValidationError):
            continue
        except Exception as error:
            raise explain_failure(error) from error
        if _was_cut_off(answer):
            raise AIError(AI_TOO_LONG)
        if isinstance(answer["parsed"], QuoteReading):
            return answer["parsed"]
        # Not in the asked shape. A second try often is.
    raise AIError(AI_UNREADABLE)
