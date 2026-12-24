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
from app.services.chosen_quotes import find_overlap
from app.services.price_builder import read_price
from app.services.pricing import money
from app.services.quote_checks import (
    category_totals,
    currency_problem,
    currency_unclear,
    tax_shares,
)


def _services(quote: VendorQuote, category: Category) -> dict[Service, Decimal]:
    amounts: dict[Service, Decimal] = {}
    for item in quote.items:
        if item.category == category:
            amounts[item.service] = amounts.get(item.service, Decimal(0)) + item.amount
    return amounts


def _compared(
    quote: VendorQuote, category: Category, guests: int, past: Decimal | None, currency: str
) -> ComparedQuote:
    amount = category_totals(quote)[category]
    # Nothing is converted, so the past says nothing about a price in another currency.
    comparable = past is not None and currency_problem(quote, currency) is None
    known_tax = quote.tax_included != TaxIncluded.YES and quote.tax_amount is not None
    share = None
    if quote.deposit is not None and quote.total:
        share = round(quote.deposit * 100 / quote.total)
    return ComparedQuote(
        id=quote.id,
        vendor_name=quote.vendor_name,
        selected=quote.selected,
        currency=None if currency_unclear(quote, currency) else quote.currency or currency,
        total=quote.total,
        category_amount=amount,
        per_guest=money(Fraction(amount) / guests),
        past_difference=amount - past if comparable else None,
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
    event, price, _ = await read_price(session, workspace, event_id, also=category)
    line = next(line for line in price.lines if line.category == category)
    past = line.past_amount
    mine = (VendorQuote.workspace_id == workspace.id, VendorQuote.event_id == event_id)
    confirmed = select(VendorQuote).where(
        *mine,
        VendorQuote.status == QuoteStatus.CONFIRMED,
        VendorQuote.items.any(category=category),
    )
    # The order in which they arrived, so that the columns do not jump around.
    in_order = confirmed.order_by(VendorQuote.created_at, VendorQuote.id)
    rows = list(await session.scalars(in_order))
    quotes = [
        _compared(quote, category, event.guest_count, past, workspace.currency) for quote in rows
    ]
    drafts = (
        select(func.count())
        .select_from(VendorQuote)
        .where(*mine, VendorQuote.status == QuoteStatus.DRAFT)
    )
    overlap = find_overlap([quote for quote in rows if quote.selected], category)
    return QuoteComparison(
        category=category,
        guest_count=event.guest_count,
        services=[s for s in services_of(category) if any(s in q.services for q in quotes)],
        past_amount=past,
        past_per_guest=None if past is None else money(Fraction(past) / event.guest_count),
        past_count=line.match_count,
        quotes=quotes,
        paid_twice=overlap.paid_twice,
        may_overlap=overlap.may_overlap,
        drafts=await session.scalar(drafts),
    )
