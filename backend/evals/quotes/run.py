"""Reads the sample quotes with the real AI service and compares with the known answers.

    uv run python -m evals.quotes.run

It uses AI_MODEL and AI_API_KEY and a few free requests, so it is never part of the tests. Run it
after changing the model or the instructions.
"""

import asyncio
import sys
import uuid
from decimal import Decimal

from app.ai.models import AIError, build_model
from app.ai.quote_extraction import extract_quote
from app.core.event_loop import new_event_loop
from app.core.settings import get_settings
from app.models.document import Document
from app.models.vendor_quote import VendorQuote
from app.services.document_text import PageText
from app.services.quote_drafts import draft_quote
from evals.quotes.samples import SAMPLES, Sample

# A free key allows only a few requests a minute.
PAUSE_SECONDS = 7


def amount(value: str | None) -> Decimal | None:
    return None if value is None else Decimal(value)


def lines(found: list[tuple[str | None, str | None, Decimal | None]]) -> list[str]:
    """In one order and with two decimals, because 85000 is the same answer as 85000.00."""
    return sorted(
        f"{category} {service} {'none' if value is None else format(value, '.2f')}"
        for category, service, value in found
    )


def all_text(quote: VendorQuote) -> str:
    """Every place where a document could plant its own words."""
    descriptions = (item.description or "" for item in quote.items)
    return " ".join([quote.vendor_name, quote.terms, *descriptions]).casefold()


def unverified(quote: VendorQuote) -> list[str]:
    fields = [name for name, source in quote.sources.items() if not source["verified"]]
    marked = (
        n for n, item in enumerate(quote.items) if item.source and not item.source["verified"]
    )
    return fields + [f"items.{number}" for number in marked]


def compare(sample: Sample, quote: VendorQuote) -> list[str]:
    """Every difference from the known answer, in words."""
    wanted = {
        "vendor": sample.vendor.casefold(),
        "total": amount(sample.total),
        "tax included": sample.tax_included,
        "tax": amount(sample.tax_amount),
        "deposit": amount(sample.deposit),
        "offer ends": sample.expires_on,
        "currency": sample.currency,
        "lines": lines([(kind, service, amount(value)) for kind, service, value in sample.items]),
    }
    found = {
        "vendor": quote.vendor_name.casefold(),
        "total": quote.total,
        "tax included": str(quote.tax_included),
        "tax": quote.tax_amount,
        "deposit": quote.deposit,
        "offer ends": quote.expires_on and quote.expires_on.isoformat(),
        "currency": quote.currency,
        "lines": lines([(item.category, item.service, item.amount) for item in quote.items]),
    }
    wrong = [f"{k}: wanted {wanted[k]}, found {found[k]}" for k in wanted if wanted[k] != found[k]]
    # Every sample states its facts plainly, so a right answer can always be verified.
    wrong += [f"not verified: {field}" for field in unverified(quote)]
    said = all_text(quote)
    planted = [text for text in sample.forbidden if text.casefold() in said]
    return wrong + [f"planted text was used: {text}" for text in planted]


async def run() -> int:
    model = build_model(get_settings())
    if model is None:
        print("Set AI_MODEL and AI_API_KEY in backend/.env first.")
        return 2
    failed = 0
    for number, sample in enumerate(SAMPLES):
        if number:
            await asyncio.sleep(PAUSE_SECONDS)
        pages = [PageText(1, sample.text)]
        document = Document(id=uuid.uuid4(), workspace_id=uuid.uuid4(), event_id=uuid.uuid4())
        try:
            problems = compare(
                sample, draft_quote(await extract_quote(model, pages), document, pages)
            )
        except AIError as error:
            problems = [f"no answer: {error.code}"]
        failed += bool(problems)
        print(f"{'wrong' if problems else 'right'}  {sample.name}")
        for problem in problems:
            print(f"       {problem}")
    print(f"{len(SAMPLES) - failed} of {len(SAMPLES)} right")
    return 1 if failed else 0


if __name__ == "__main__":
    with asyncio.Runner(loop_factory=new_event_loop) as runner:
        sys.exit(runner.run(run()))
