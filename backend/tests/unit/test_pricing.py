from decimal import Decimal
from uuid import uuid4

import pytest

from app.models.enums import Category, ChargeKind, EventType, Stage
from app.services.pricing import (
    Basis,
    PastEvent,
    PriceInput,
    is_similar_size,
    suggest_price,
)

VENUE, CATERING, PHOTOGRAPHY = Category.VENUE, Category.CATERING, Category.PHOTOGRAPHY


def price_input(
    guests=100,
    year=2026,
    categories=None,
    charge=("markup", "20"),
    increase="0",
    tax_rate="0",
    selected=None,
    overrides=None,
):
    """Build a PriceInput; categories default to whatever has a quote or override."""
    selected = {k: Decimal(v) for k, v in (selected or {}).items()}
    overrides = {k: Decimal(v) for k, v in (overrides or {}).items()}
    return PriceInput(
        guest_count=guests,
        year=year,
        categories=list({**selected, **overrides}) if categories is None else categories,
        charge_kind=ChargeKind(charge[0]),
        charge_value=Decimal(charge[1]),
        yearly_increase=Decimal(increase),
        client_tax_rate=Decimal(tax_rate),
        selected=selected,
        overrides=overrides,
    )


def past(guests=100, year=2026, charged=None, **costs):
    """Build a PastEvent; costs are given by category name."""
    return PastEvent(
        id=uuid4(),
        name=f"{guests} guests",
        guest_count=guests,
        year=year,
        costs={Category(name): Decimal(amount) for name, amount in costs.items()},
        charged=None if charged is None else Decimal(charged),
    )


def test_enum_values_are_the_lowercase_names():
    for enum in (Stage, EventType, Category, ChargeKind, Basis):
        assert all(member.value == member.name.lower() for member in enum)
    assert [s.value for s in Stage] == [
        "inquiry",
        "quoted",
        "booked",
        "planning",
        "event_week",
        "completed",
        "cancelled",
    ]
    assert [t.value for t in EventType] == ["wedding", "corporate", "birthday", "other"]
    assert [c.value for c in Category] == [
        "venue",
        "catering",
        "photography",
        "decor",
        "music",
        "other",
    ]
    assert [k.value for k in ChargeKind] == ["markup", "flat_fee", "percent_fee"]


def test_size_match_includes_thirty_percent_edges():
    assert is_similar_size(100, 70) and is_similar_size(100, 130)
    assert not is_similar_size(100, 69) and not is_similar_size(100, 131)


def test_size_match_is_exact_for_uneven_guest_counts():
    # 30 percent of 10 is exactly 3; float arithmetic is easy to get wrong here.
    assert is_similar_size(10, 7) and is_similar_size(10, 13)
    assert is_similar_size(90, 63) and is_similar_size(90, 117)
    assert not is_similar_size(90, 62) and not is_similar_size(90, 118)


def test_catering_scales_per_guest():
    result = suggest_price(
        price_input(guests=180, categories=[CATERING]),
        [past(150, catering="5700"), past(160, catering="6720"), past(200, catering="9200")],
    )
    line = result.lines[0]
    assert line.amount == Decimal("7560.00")  # median 42 per guest
    assert (line.low, line.high) == (Decimal("6840.00"), Decimal("8280.00"))
    assert (result.cost_low, result.cost_high) == (Decimal("6840.00"), Decimal("8280.00"))
    assert line.basis == Basis.PAST_EVENTS and line.match_count == 3


def test_other_categories_use_the_median_per_event():
    result = suggest_price(
        price_input(guests=130, categories=[VENUE]),
        [past(100, venue="4000"), past(120, venue="5000")],
    )
    assert result.lines[0].amount == Decimal("4500.00")


def test_markup_matches_the_design_example():
    result = suggest_price(
        price_input(overrides={VENUE: "4800", CATERING: "7560", PHOTOGRAPHY: "1700"}), []
    )
    assert (result.cost, result.total) == (Decimal("14060.00"), Decimal("16872.00"))
    assert result.fee == 0 and result.subtotal == Decimal("16872.00")
    assert result.complete


@pytest.mark.parametrize(
    "kind,value,fee,tax,total",
    [
        ("flat_fee", "1500", "1500.00", "2070.00", "13570.00"),
        ("percent_fee", "10", "1000.00", "1980.00", "12980.00"),
    ],
)
def test_fee_and_tax(kind, value, fee, tax, total):
    r = suggest_price(
        price_input(charge=(kind, value), tax_rate="18", overrides={VENUE: "10000"}), []
    )
    assert (r.fee, r.tax, r.total) == (Decimal(fee), Decimal(tax), Decimal(total))


@pytest.mark.parametrize("count,low_confidence", [(1, True), (2, True), (3, False)])
def test_fewer_than_three_matches_is_low_confidence(count, low_confidence):
    events = [past(venue="1000") for _ in range(count)]
    line = suggest_price(price_input(categories=[VENUE]), events).lines[0]
    assert (line.match_count, line.low_confidence) == (count, low_confidence)


def test_override_is_never_low_confidence():
    data = price_input(overrides={VENUE: "900"})
    line = suggest_price(data, [past(venue="1000")]).lines[0]
    assert not line.low_confidence


def test_missing_category_blocks_the_totals():
    data = price_input(categories=[VENUE, CATERING], overrides={VENUE: "900"})
    r = suggest_price(data, [past(300, catering="5000")])  # wrong size, so no match
    line = r.lines[1]
    assert line.basis == Basis.MISSING and line.match_count == 0
    assert (line.amount, line.low, line.high) == (None, None, None)
    assert not line.low_confidence and not r.complete
    totals = (r.cost, r.cost_low, r.cost_high, r.fee, r.subtotal, r.tax, r.total)
    assert totals == (None,) * 7
    assert r.lines[0].amount == Decimal("900.00")  # known lines are still shown


def test_yearly_increase_compounds():
    data = price_input(year=2026, increase="10", categories=[VENUE])
    assert suggest_price(data, [past(year=2024, venue="1000")]).total == Decimal("1452.00")
    assert suggest_price(data, [past(year=2024, venue="1000")]).cost == Decimal("1210.00")


def test_later_event_gets_no_decrease():
    data = price_input(year=2026, increase="10", categories=[VENUE])
    assert suggest_price(data, [past(year=2028, venue="1000")]).cost == Decimal("1000.00")


def test_override_beats_quote_which_beats_past_events():
    data = price_input(
        categories=[VENUE, CATERING, PHOTOGRAPHY],
        selected={VENUE: "200", CATERING: "300"},
        overrides={VENUE: "100"},
    )
    result = suggest_price(data, [past(venue="1", catering="2", photography="3")])
    assert [(line.basis, line.amount) for line in result.lines] == [
        (Basis.OVERRIDE, Decimal("100.00")),
        (Basis.SELECTED_QUOTE, Decimal("300.00")),
        (Basis.PAST_EVENTS, Decimal("3.00")),
    ]
    # A decided amount has no range of its own.
    assert (result.cost_low, result.cost_high) == (Decimal("403.00"), Decimal("403.00"))


def test_similar_contains_only_size_matched_events():
    near = past(130, charged="20000", venue="1000")
    far = past(131, venue="9000")
    result = suggest_price(price_input(categories=[VENUE]), [near, far])
    assert result.similar == [near]
    assert result.lines[0].amount == Decimal("1000.00")


def test_cost_is_the_sum_of_the_rounded_lines():
    # Each line rounds up from half a cent; rounding only the sum would give 20.01.
    data = price_input(charge=("markup", "0"), overrides={VENUE: "10.005", CATERING: "10.005"})
    result = suggest_price(data, [])
    assert [line.amount for line in result.lines] == [Decimal("10.01")] * 2
    assert result.cost == result.total == Decimal("20.02")


def test_shown_amounts_add_up():
    data = price_input(charge=("percent_fee", "12.5"), tax_rate="7.5", overrides={VENUE: "0.20"})
    r = suggest_price(data, [])
    assert (r.fee, r.subtotal) == (Decimal("0.03"), Decimal("0.23"))
    assert (r.tax, r.total) == (Decimal("0.02"), Decimal("0.25"))


def test_markup_subtotal_is_rounded_before_tax():
    data = price_input(charge=("markup", "12.5"), tax_rate="50", overrides={VENUE: "0.92"})
    r = suggest_price(data, [])
    # 0.92 and 12.5 percent is 1.035. Left unrounded, the total would be 1.555.
    assert (str(r.subtotal), str(r.tax), str(r.total)) == ("1.04", "0.52", "1.56")


@pytest.mark.parametrize(
    "costs",
    [
        ["170"],
        # Even count: neither value ends, but their mean is exactly on the half cent.
        ["160", "180"],
    ],
)
def test_exact_half_cent_rounds_up(costs):
    # 170 / 154 * 217 * 1.1 ** 3 is exactly 318.835.
    data = price_input(guests=217, year=2026, increase="10", categories=[CATERING])
    events = [past(154, year=2023, catering=cost) for cost in costs]
    assert suggest_price(data, events).lines[0].amount == Decimal("318.84")


@pytest.mark.parametrize(
    "changes,message",
    [
        ({"categories": []}, "at least one category"),
        ({"categories": [VENUE, VENUE]}, "duplicate"),
        ({"guests": 0, "categories": [VENUE]}, "guest_count"),
        ({"increase": "-100", "categories": [VENUE]}, "yearly_increase"),
        ({"categories": [VENUE], "selected": {CATERING: "1"}}, "not needed: catering"),
        ({"categories": [VENUE], "overrides": {CATERING: "1"}}, "not needed: catering"),
    ],
)
def test_input_that_would_misprice_is_refused(changes, message):
    with pytest.raises(ValueError, match=message):
        suggest_price(price_input(**changes), [])


def test_past_event_without_guests_is_refused():
    with pytest.raises(ValueError, match="past event"):
        suggest_price(price_input(categories=[VENUE]), [past(0, venue="1")])
