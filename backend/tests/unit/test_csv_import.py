"""What each cell of a past-event file may contain."""

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.models.enums import Category, EventType
from app.services.csv_import import parse_past_events
from tests.unit.csv_helpers import GOOD, HEADER, TODAY, csv_bytes, failure, fixed_today, places

__all__ = ["fixed_today"]


def test_excel_file_with_bom_and_commas():
    data = ("\ufeff" + HEADER + 'Rao,wedding,2025-02-10,150,"14,500","4,200",6300,,,,\n').encode()
    event = parse_past_events(data)[0]
    assert event.costs == {Category.VENUE: Decimal("4200"), Category.CATERING: Decimal("6300")}
    assert event.charged_amount == Decimal("14500")
    assert (event.name, event.event_type) == ("Rao", EventType.WEDDING)
    assert (event.event_date, event.guest_count) == (date(2025, 2, 10), 150)


def test_blank_charged_amount_is_none():
    event = parse_past_events(csv_bytes("Rao,wedding,2025-02-10,150,,1,,,,,\n"))[0]
    assert event.charged_amount is None


def test_spaces_and_capitals_in_header_and_type_are_accepted():
    header = HEADER.replace("name,event_type,event_date", " Name , EVENT_TYPE,Event_Date")
    data = csv_bytes(" Rao ,Wedding,2025-02-10,150,,1,,,,,\n", header=header)
    event = parse_past_events(data)[0]
    assert (event.name, event.event_type) == ("Rao", EventType.WEDDING)


def test_errors_name_row_and_column():
    error = failure(csv_bytes("Rao,wedding,10/02/2025,150,,1,,,,,\n"))
    assert (error.status, error.code) == (422, "invalid_csv")
    assert places(error) == [(2, "event_date")]


def test_every_bad_row_is_reported():
    data = csv_bytes(
        "Rao,wedding,2025-02-30,150,,1,,,,,\n",
        GOOD,
        ",party,2025-02-10,0,,1,,,,,\n",
    )
    assert places(failure(data)) == [
        (2, "event_date"),
        (4, "name"),
        (4, "event_type"),
        (4, "guest_count"),
    ]


def test_long_error_lists_are_capped():
    error = failure(csv_bytes("Rao,wedding,bad,150,,1,,,,,\n" * 200))
    assert len(error.details) == 50
    assert "first 50" in error.message


@pytest.mark.parametrize(
    "amount",
    [
        "-1",
        "4,20",
        "1,0000",
        "1,2345",
        "12,34",
        "1,000,00,000",
        "1,45,00",
        ",100",
        "1.234",
        "1e3",
        "1_000",
        "NaN",
        "abc",
        "$100",
        "10000000000",
    ],
)
def test_bad_amounts_are_rejected(amount):
    row = f'Rao,wedding,2025-02-10,150,,"{amount}",,,,,\n'
    assert places(failure(csv_bytes(row))) == [(2, "venue")]


def test_grouped_and_largest_amounts_are_accepted():
    row = 'Rao,wedding,2025-02-10,"1,200","9,999,999,999.99","1,234,567.50",0,,,,\n'
    event = parse_past_events(csv_bytes(row))[0]
    assert event.guest_count == 1200
    assert event.charged_amount == Decimal("9999999999.99")
    assert event.costs == {Category.VENUE: Decimal("1234567.50"), Category.CATERING: Decimal("0")}


@pytest.mark.parametrize(
    ("row", "column"),
    [
        ("Rao,wedding,20250210,150,,1,,,,,\n", "event_date"),
        ("Rao,wedding,2025-02-10,150.0,,1,,,,,\n", "guest_count"),
        ("Rao,wedding,2025-02-10,-5,,1,,,,,\n", "guest_count"),
        ("Rao,wedding,2025-02-10,150,-1,1,,,,,\n", "charged"),
        ("Rao,wedding,2025-02-10,150,,,,,,,\n", "costs"),
        ("x" * 201 + ",wedding,2025-02-10,150,,1,,,,,\n", "name"),
    ],
)
def test_bad_values_point_at_their_column(row, column):
    assert places(failure(csv_bytes(row))) == [(2, column)]


def test_messages_are_plain_sentences():
    error = failure(csv_bytes(",party,x,x,x,x,,,,,\n", "Rao,wedding,2025-02-10,150,,,,,,,\n"))
    for message in [error.message] + [item["message"] for item in error.details]:
        assert message.endswith(".")
        for jargon in ("Input", "valid ", "Value error", "Decimal", "String", "dictionary"):
            assert jargon not in message


@pytest.mark.parametrize(
    ("written", "value"),
    [
        ("4,200", "4200"),
        ("145,000", "145000"),
        ("1,45,000", "145000"),
        ("12,34,567.50", "1234567.50"),
    ],
)
def test_thousands_and_indian_grouping(written, value):
    row = f'Rao,wedding,2025-02-10,150,"{written}","{written}",,,,,\n'
    event = parse_past_events(csv_bytes(row))[0]
    assert event.charged_amount == event.costs[Category.VENUE] == Decimal(value)


@pytest.mark.parametrize("days_ahead", [-1, 0, 1])
def test_dates_up_to_tomorrow_are_accepted(days_ahead):
    day = TODAY + timedelta(days=days_ahead)
    assert parse_past_events(csv_bytes(f"Rao,wedding,{day},150,,1,,,,,\n"))[0].event_date == day


def test_future_date_is_rejected():
    day = TODAY + timedelta(days=2)
    error = failure(csv_bytes(f"Rao,wedding,{day},150,,1,,,,,\n"))
    assert places(error) == [(2, "event_date")]
    assert error.details[0]["message"] == "The event date cannot be in the future."


def test_guest_limit_is_stated():
    error = failure(csv_bytes("Rao,wedding,2025-02-10,1000001,,1,,,,,\n"))
    assert places(error) == [(2, "guest_count")]
    assert "1,000,000" in error.details[0]["message"]


@pytest.mark.parametrize(
    "name", ['"Rao\nfamily"', "Rao\tfamily", "Rao\x07", "\u200b\u200d", "\u2060"]
)
def test_names_with_hidden_characters_are_rejected(name):
    error = failure(csv_bytes(f"{name},wedding,2025-02-10,150,,1,,,,,\n"))
    assert places(error) == [(2, "name")]
    assert "hidden characters" in error.details[0]["message"]


@pytest.mark.parametrize(
    "name",
    ["\u0915\u094d\u200d\u0937 family", "\u0d28\u0d4d\u200d", "a\u200cb", "Jos\u00e9 & Co.", "50"],
)
def test_normal_names_in_any_script_are_accepted(name):
    assert parse_past_events(csv_bytes(f"{name},wedding,2025-02-10,150,,1,,,,,\n"))[0].name == name
