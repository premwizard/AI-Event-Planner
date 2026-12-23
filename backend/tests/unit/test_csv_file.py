"""The layout of a past-event file: its columns, rows, encoding and size."""

from decimal import Decimal

import pytest

from app.models.enums import Category
from app.services.csv_import import parse_past_events
from tests.unit.csv_helpers import (
    GOOD,
    HEADER,
    csv_bytes,
    failure,
    fixed_today,
    places,
)

__all__ = ["fixed_today"]


def test_blank_rows_and_trailing_lines_are_ignored():
    data = csv_bytes(GOOD, ",,,,,,,,,,\n", "\n", GOOD, "\n\n")
    assert len(parse_past_events(data)) == 2


def test_row_numbers_count_blank_rows_and_multiline_cells():
    data = csv_bytes('"Rao\n",wedding,2025-02-10,150,,1,,,,,\n', "\n", ",x,,,,,,,,,\n")
    assert {row for row, _ in places(failure(data))} == {4}


def test_short_rows_are_read_as_blank_cells():
    event = parse_past_events(csv_bytes("Rao,wedding,2025-02-10,150,,1\n"))[0]
    assert event.costs == {Category.VENUE: Decimal("1")}


def test_missing_header_column():
    error = failure(csv_bytes(GOOD, header=HEADER.replace("guest_count,", "")))
    assert error.status == 422
    assert places(error) == [(1, "guest_count")]


@pytest.mark.parametrize("extra", ["flowers", "venue"])
def test_unknown_or_repeated_header_column(extra):
    error = failure(csv_bytes(GOOD, header=HEADER.strip() + f",{extra}\n"))
    assert places(error) == [(1, extra)]


def test_empty_trailing_columns_are_ignored():
    data = csv_bytes(GOOD.strip() + ",,\n", header=HEADER.strip() + ",,\n")
    assert len(parse_past_events(data)) == 1


@pytest.mark.parametrize("data", [b"", b"\n\n", HEADER.encode(), (HEADER + ",,,\n").encode()])
def test_file_without_events(data):
    assert failure(data).status == 422


def test_non_utf8_file():
    error = failure(csv_bytes() + b"Jos\xe9,wedding,2025-02-10,150,,1,,,,,\n")
    assert error.status == 422
    assert "UTF-8" in error.message


@pytest.mark.parametrize("row", ['"Rao,wedding\n', "x" * 200_000 + "\n"])
def test_broken_csv_is_a_422(row):
    assert failure(csv_bytes(row)).status == 422


def test_thousand_rows_are_allowed_but_no_more():
    assert len(parse_past_events(csv_bytes(GOOD * 1000, "\n"))) == 1000
    assert failure(csv_bytes(GOOD * 1001)).status == 422


def test_file_over_one_megabyte():
    assert failure(b"x" * (1024 * 1024 + 1)).status == 413


@pytest.mark.parametrize(
    "row",
    [
        "Rao,wedding,2025-02-10,150,,4,200,,,,,\n",
        "Rao,wedding,2025-02-10,150,14,500,4200,6300,,,,\n",
        "Rao,wedding,2025-02-10,150,,1,2,3,4,5,6,7\n",
        GOOD.strip() + ",\n",
    ],
)
def test_extra_cells_reject_the_row_even_when_blank(row):
    # failure() also proves that no events are returned, not even from the good row.
    error = failure(csv_bytes(GOOD, row))
    assert places(error) == [(3, "row")]
    assert "quotes" in error.details[0]["message"]


@pytest.mark.parametrize(
    ("header", "row", "column"),
    [
        (HEADER.replace("venue", ",venue"), "Rao,wedding,2025-02-10,150,,x,1,,,,,\n", "column 6"),
        (HEADER.strip() + ",\n", GOOD.strip() + ",900\n", "column 12"),
    ],
)
def test_values_under_an_unnamed_column_are_reported(header, row, column):
    assert places(failure(csv_bytes(row, header=header))) == [(2, column)]


def test_blank_unnamed_column_in_the_middle_is_ignored():
    header = HEADER.replace("venue", ",venue")
    data = csv_bytes("Rao,wedding,2025-02-10,150,,,7,,,,,\n", header=header)
    assert parse_past_events(data)[0].costs == {Category.VENUE: Decimal("7")}


@pytest.mark.parametrize("separator", [";", "\t"])
def test_wrong_separator_gets_one_clear_message(separator):
    data = csv_bytes(GOOD, header=HEADER).replace(b",", separator.encode())
    error = failure(data)
    assert error.details == []
    assert "separated by commas" in error.message


def test_nul_characters_get_the_encoding_message():
    error = failure(csv_bytes("Rao\x00,wedding,2025-02-10,150,,1,,,,,\n"))
    assert "CSV UTF-8" in error.message


def test_long_column_names_are_shortened():
    error = failure(csv_bytes(GOOD, header=HEADER.strip() + "," + "z" * 5000 + "\n"))
    (problem,) = error.details
    assert len(problem["column"]) == 50
    assert len(problem["message"]) < 150


def test_too_long_cell_is_named_as_such():
    assert "too long" in failure(csv_bytes("x" * 200_000 + "\n")).message
