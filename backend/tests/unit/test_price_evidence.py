"""The past costs behind each estimate, and what is known of a partly priced event."""

from decimal import Decimal

import pytest

from app.models.enums import Category
from app.services.pricing import suggest_price
from tests.unit.test_pricing import past, price_input

VENUE, CATERING, MUSIC = Category.VENUE, Category.CATERING, Category.MUSIC


def known(result):
    return result.known_cost, result.known_charge, result.known_total


def test_evidence_is_oldest_first_after_the_increase():
    # The caller gives the latest event first.
    new, old = past(110, year=2025, venue="1000"), past(90, year=2024, venue="1000")
    data = price_input(year=2026, increase="10", categories=[VENUE])
    line = suggest_price(data, [new, old]).lines[0]
    assert [(e.event_id, e.name, e.guest_count, e.amount, e.per_guest) for e in line.evidence] == [
        (old.id, "90 guests", 90, Decimal("1210.00"), None),
        (new.id, "110 guests", 110, Decimal("1100.00"), None),
    ]


def test_catering_evidence_has_the_price_per_guest():
    data = price_input(guests=180, year=2026, increase="10", categories=[CATERING])
    line = suggest_price(data, [past(150, year=2025, catering="5700")]).lines[0]
    found = line.evidence[0]
    # 38 a guest and 10 percent more, for the 180 guests of the new event.
    assert (found.per_guest, found.amount) == (Decimal("41.80"), Decimal("7524.00"))
    assert found.guest_count == 150


def test_evidence_matches_the_range_and_skips_other_events():
    events = [past(venue="10.005"), past(venue="30"), past(music="5"), past(300, venue="1")]
    line = suggest_price(price_input(categories=[VENUE]), events).lines[0]
    amounts = [e.amount for e in line.evidence]
    assert (min(amounts), max(amounts), len(amounts)) == (line.low, line.high, line.match_count)


def test_a_typed_amount_still_shows_evidence():
    data = price_input(categories=[VENUE, MUSIC], overrides={VENUE: "900"})
    lines = suggest_price(data, [past(venue="1000")]).lines
    assert [e.amount for e in lines[0].evidence] == [Decimal("1000.00")]
    assert lines[1].evidence == []


@pytest.mark.parametrize(
    "charge,charge_amount,total",
    [
        (("markup", "20"), "200.00", "1320.00"),
        # The whole fee, although part of the cost is still unknown.
        (("flat_fee", "500"), "500.00", "1650.00"),
        (("percent_fee", "10"), "100.00", "1210.00"),
    ],
)
def test_known_totals_cover_the_priced_lines(charge, charge_amount, total):
    data = price_input(
        charge=charge, tax_rate="10", categories=[VENUE, MUSIC], overrides={VENUE: "1000"}
    )
    result = suggest_price(data, [])
    assert result.missing == [MUSIC]
    assert known(result) == (Decimal("1000.00"), Decimal(charge_amount), Decimal(total))
    assert (result.cost, result.total, result.complete) == (None, None, False)


@pytest.mark.parametrize("kind", ["markup", "flat_fee", "percent_fee"])
def test_known_totals_equal_the_totals_when_nothing_is_missing(kind):
    data = price_input(
        charge=(kind, "12.5"), tax_rate="7.5", overrides={VENUE: "10.21", MUSIC: "0"}
    )
    result = suggest_price(data, [])
    assert result.missing == []
    assert known(result) == (result.cost, result.subtotal - result.cost, result.total)


def test_nothing_priced_is_unknown_and_not_zero():
    data = price_input(charge=("flat_fee", "500"), categories=[VENUE, MUSIC])
    result = suggest_price(data, [])
    assert result.missing == [VENUE, MUSIC]
    assert known(result) == (None, None, None)


def test_a_free_category_is_known():
    data = price_input(categories=[VENUE, MUSIC], overrides={VENUE: "0"})
    assert known(suggest_price(data, [])) == (Decimal("0.00"),) * 3


@pytest.mark.parametrize(
    "chosen,per_guest",
    [
        ({}, "38.00"),
        ({"selected": {CATERING: "4000"}}, "40.00"),
        # Exactly on the half cent.
        ({"overrides": {CATERING: "1000.50"}}, "10.01"),
        ({"overrides": {CATERING: "0"}}, "0.00"),
    ],
)
def test_catering_line_has_a_price_per_guest_whatever_its_basis(chosen, per_guest):
    data = price_input(guests=100, categories=[CATERING], **chosen)
    line = suggest_price(data, [past(100, catering="3800")]).lines[0]
    assert line.per_guest == Decimal(per_guest)


def test_price_per_guest_is_rounded_only_once():
    # 0.02 for 5 guests is 0.004 each. Dividing the rounded line amount, 0.02 for 4, gives 0.005.
    data = price_input(guests=4, categories=[CATERING])
    line = suggest_price(data, [past(5, catering="0.02")]).lines[0]
    assert line.amount == Decimal("0.02")
    assert line.per_guest == line.evidence[0].per_guest == Decimal("0.00")


def test_only_priced_catering_has_a_price_per_guest():
    data = price_input(categories=[VENUE, CATERING], overrides={VENUE: "900"})
    assert [line.per_guest for line in suggest_price(data, []).lines] == [None, None]
