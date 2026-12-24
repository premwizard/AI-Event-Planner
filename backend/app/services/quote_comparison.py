"""Vendors for one category side by side. All sums are made here, none in the browser."""

import uuid
from decimal import Decimal
from fractions import Fraction

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import Category, QuoteStatus, Service, TaxIncluded, services_of
from app.models.vendor_quote import VendorQuote
from app.models.workspace import Workspace
from app.schemas.fields import utc_today
from app.schemas.vendor_quote import ComparedQuote, QuoteComparison
from app.services.price_builder import read_price
from app.services.pricing import money
from app.services.quote_checks import category_totals, tax_shares

# Nearly every vendor delivers something, and "other" lines are rarely the same thing.
NEVER_TWICE = (Service.DELIVERY, Service.OTHER)


def _services(quote: VendorQuote, category: Category) -> dict[Service, Decimal]:
    amounts: dict[Service, Decimal] = {}
    for item in quote.items:
        if item.category == category:
            amounts[item.service] = amounts.get(item.service, Decimal(0)) + item.amount
    return amounts


def _compared(
    quote: VendorQuote, category: Category, guests: int, past: Decimal | None
) -> ComparedQuote:
    amount = category_totals(quote)[category]
    known_tax = quote.tax_included != TaxIncluded.YES and quote.tax_amount is not None
    share = None
    if quote.deposit is not None and quote.total:
        share = round(quote.deposit * 100 / quote.total)
    return ComparedQuote(
        id=quote.id,
        vendor_name=quote.vendor_name,
        selected=quote.selected,
        total=quote.total,
        category_amount=amount,
        per_guest=money(Fraction(amount) / guests),
        past_difference=None if past is None else amount - past,
        tax_included=quote.tax_included,
        tax_amount=tax_shares(quote)[category] if known_tax else None,
        deposit=quote.deposit,
        deposit_percent=share,
        expires_on=quote.expires_on,
        days_left=(quote.expires_on - utc_today()).days if quote.expires_on else None,
        terms=quote.terms,
        services=_services(quote, category),
    )


async def compare_quotes(
    session: AsyncSession, workspace: Workspace, event_id: uuid.UUID, category: Category
) -> QuoteComparison:
    event, price = await read_price(session, workspace, event_id)
    line = next((line for line in price.lines if line.category == category), None)
    past = line and line.past_amount
    mine = (VendorQuote.workspace_id == workspace.id, VendorQuote.event_id == event_id)
    confirmed = select(VendorQuote).where(
        *mine,
        VendorQuote.status == QuoteStatus.CONFIRMED,
        VendorQuote.items.any(category=category),
    )
    # The order in which they arrived, so that the columns do not jump around.
    rows = await session.scalars(confirmed.order_by(VendorQuote.created_at, VendorQuote.id))
    quotes = [_compared(quote, category, event.guest_count, past) for quote in rows]
    drafts = (
        select(func.count())
        .select_from(VendorQuote)
        .where(*mine, VendorQuote.status == QuoteStatus.DRAFT)
    )
    chosen = [quote for quote in quotes if quote.selected]
    order = services_of(category)
    return QuoteComparison(
        category=category,
        guest_count=event.guest_count,
        services=[s for s in order if any(s in quote.services for quote in quotes)],
        past_amount=past,
        past_per_guest=None if past is None else money(Fraction(past) / event.guest_count),
        past_count=line.match_count if line else 0,
        quotes=quotes,
        paid_twice=[
            s
            for s in order
            if s not in NEVER_TWICE and sum(s in quote.services for quote in chosen) > 1
        ],
        drafts=await session.scalar(drafts),
    )
