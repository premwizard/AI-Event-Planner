import uuid

from fastapi import APIRouter

from app.core.pagination import DEFAULT_LIMIT, Page
from app.models.enums import Category
from app.models.vendor_quote import VendorQuote
from app.models.workspace import Workspace
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.vendor_quote import (
    ChosenQuoteOut,
    QuoteComparison,
    Selection,
    VendorQuoteCreate,
    VendorQuoteIn,
    VendorQuoteOut,
    VendorQuoteSummary,
)
from app.services import vendor_quotes
from app.services.quote_comparison import compare_quotes

router = APIRouter(tags=["vendor quotes"])


def _full(quote: VendorQuote, workspace: Workspace) -> VendorQuoteOut:
    problems = vendor_quotes.problems_of(quote, workspace)
    return VendorQuoteOut.build_full(quote, problems, workspace.currency)


@router.get("/events/{event_id}/vendor-quotes", response_model=Page[VendorQuoteSummary])
async def read_list(
    event_id: uuid.UUID,
    workspace: CurrentWorkspace,
    session: Session,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
):
    quotes, next_cursor = await vendor_quotes.list_quotes(
        session, workspace.id, event_id, cursor, limit
    )
    return {"items": [VendorQuoteSummary.build(q) for q in quotes], "next_cursor": next_cursor}


@router.post("/events/{event_id}/vendor-quotes", status_code=201, response_model=VendorQuoteOut)
async def create(
    event_id: uuid.UUID, data: VendorQuoteCreate, workspace: CurrentWorkspace, session: Session
):
    return _full(await vendor_quotes.create_quote(session, workspace, event_id, data), workspace)


@router.get("/events/{event_id}/quote-comparison", response_model=QuoteComparison)
async def compare(
    event_id: uuid.UUID, category: Category, workspace: CurrentWorkspace, session: Session
):
    return await compare_quotes(session, workspace, event_id, category)


@router.get("/vendor-quotes/{quote_id}", response_model=VendorQuoteOut)
async def read_one(quote_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    return _full(await vendor_quotes.get_quote(session, workspace.id, quote_id), workspace)


@router.put("/vendor-quotes/{quote_id}", response_model=VendorQuoteOut)
async def replace(
    quote_id: uuid.UUID, data: VendorQuoteIn, workspace: CurrentWorkspace, session: Session
):
    return _full(await vendor_quotes.update_quote(session, workspace, quote_id, data), workspace)


@router.put("/vendor-quotes/{quote_id}/selected", response_model=ChosenQuoteOut)
async def choose(
    quote_id: uuid.UUID, data: Selection, workspace: CurrentWorkspace, session: Session
):
    quote, overlap = await vendor_quotes.select_quote(session, workspace, quote_id, data.selected)
    problems = vendor_quotes.problems_of(quote, workspace)
    return ChosenQuoteOut.build_full(quote, problems, workspace.currency, **vars(overlap))


@router.delete("/vendor-quotes/{quote_id}", status_code=204)
async def delete(quote_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    await vendor_quotes.delete_quote(session, workspace.id, quote_id)
