"""Text that does not run from left to right: every direction is read by itself."""

import pytest

from tests.unit.pdf_helpers import content_pdf, draw_pdf, write
from tests.unit.test_pdf_text import read, rows

TABLE = [["Chairs", "10", "45,000"], ["Tables", "18", "22,500"], ["Lamps", "12", "9,000"]]
TABLE += [["Vases", "45", "611,788"]]


def draw_table(canvas, angle: float, spacing: float, reverse=False) -> None:
    """The table around the middle of the page, turned by this many degrees."""
    canvas.saveState()
    canvas.setFont("Helvetica", 10)
    canvas.translate(300, 400)
    canvas.rotate(angle)
    cells = [
        (100 * column, -spacing * row, text)
        for row, texts in enumerate(TABLE)
        for column, text in enumerate(texts)
    ]
    write(canvas, cells[::-1] if reverse else cells)
    canvas.restoreState()


# At 11.12 and 30.58 the rows are as far apart as "10" and "45,000" are wide.
@pytest.mark.parametrize("spacing", [11.12, 11.5, 14, 30.58])
@pytest.mark.parametrize("angle", [90, 180, 270, 45, 30.4, 200])
@pytest.mark.parametrize("reverse", [False, True])
def test_a_turned_table_keeps_its_rows_and_numbers(angle, spacing, reverse):
    def draw(canvas):
        draw_table(canvas, angle, spacing, reverse)
        canvas.showPage()

    assert rows(draw_pdf(draw)) == TABLE


def test_upright_and_sideways_text_on_one_page():
    def draw(canvas):
        draw_table(canvas, 90, 11.5)
        write(canvas, [(50, 700, "Total"), (200, 700, "78,000"), (250, 400, "2,70,000")])
        canvas.showPage()

    assert rows(draw_pdf(draw)) == [["Total", "78,000"], ["2,70,000"], *TABLE]


# How Chrome writes 3,826,411 and 611788 with its usual small moves between digits.
@pytest.mark.parametrize("matrix", ["0 1 -1 0 300 400", "0 -1 1 0 300 400", "-1 0 0 -1 300 400"])
def test_a_turned_number_in_several_pieces_stays_whole(matrix):
    data = content_pdf(
        f"{matrix} cm BT /F1 10 Tf 0 0 Td [(3,826,4) 8 (1) 74 (1)] TJ "
        "0 -12 Td [(61) 20 (1788)] TJ ET"
    )
    assert rows(data) == [["3,826,411"], ["611788"]]


def test_slanted_pieces_are_never_joined():
    data = content_pdf("0.8 0.6 -0.6 0.8 300 400 cm BT /F1 10 Tf 0 0 Td [(45) 5 (000)] TJ ET")
    assert read(data).split() == ["45", "000"]


def test_a_negative_text_size_is_a_half_turn():
    # Some programs undo a turned page this way, so the text is upright again.
    data = content_pdf(
        "-1 0 0 -1 600 800 cm BT /F1 -12 Tf 500 100 Td (Hall) Tj -90 0 Td (45,) Tj (000) Tj "
        "90 -20 Td (Staff) Tj -90 0 Td (8,000) Tj ET"
    )
    assert rows(data) == [["Staff", "8,000"], ["Hall", "45,000"]]
