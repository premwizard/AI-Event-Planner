import uuid

from fastapi import APIRouter

from app.core.pagination import DEFAULT_LIMIT, Page
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.pricing import (
    ClientQuoteOut,
    ClientQuotePrint,
    ClientQuoteRequest,
    ClientQuoteSummary,
    PriceOut,
    PriceUpdate,
)
from app.services import client_quotes, price_builder

router = APIRouter(tags=["pricing"])


@router.get("/events/{event_id}/price", response_model=PriceOut)
async def read_price(event_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    event, result = await price_builder.read_price(session, workspace, event_id)
    vendors = await price_builder.selected_vendors(session, event)
    return PriceOut.from_result(event, result, vendors)


@router.put("/events/{event_id}/price", response_model=PriceOut)
async def replace_price(
    event_id: uuid.UUID, data: PriceUpdate, workspace: CurrentWorkspace, session: Session
):
    event, result = await price_builder.save_price(session, workspace, event_id, data)
    vendors = await price_builder.selected_vendors(session, event)
    return PriceOut.from_result(event, result, vendors)


@router.post("/events/{event_id}/price/preview", response_model=PriceOut)
async def preview_price(
    event_id: uuid.UUID, data: PriceUpdate, workspace: CurrentWorkspace, session: Session
):
    event, result = await price_builder.preview_price(session, workspace, event_id, data)
    vendors = await price_builder.selected_vendors(session, event)
    return PriceOut.from_result(data, result, vendors)


@router.post("/events/{event_id}/client-quotes", status_code=201, response_model=ClientQuoteOut)
async def save_quote(
    event_id: uuid.UUID,
    workspace: CurrentWorkspace,
    session: Session,
    data: ClientQuoteRequest | None = None,
):
    expected_total = data and data.expected_total
    return await client_quotes.save_client_quote(session, workspace, event_id, expected_total)


@router.get("/events/{event_id}/client-quotes", response_model=Page[ClientQuoteSummary])
async def read_quotes(
    event_id: uuid.UUID,
    workspace: CurrentWorkspace,
    session: Session,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
):
    items, next_cursor = await client_quotes.list_client_quotes(
        session, workspace.id, event_id, cursor, limit
    )
    return {"items": items, "next_cursor": next_cursor}


@router.get("/client-quotes/{quote_id}", response_model=ClientQuoteOut)
async def read_quote(quote_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    return await client_quotes.get_client_quote(session, workspace.id, quote_id)


@router.get("/client-quotes/{quote_id}/print", response_model=ClientQuotePrint)
async def read_print_view(quote_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    quote = await client_quotes.get_client_quote(session, workspace.id, quote_id)
    return client_quotes.print_view(quote)
