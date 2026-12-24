"""Slightly crooked words, as recognition software puts on a scan: a price stays in its row."""

import random

import pytest

from tests.unit.pdf_helpers import content_pdf, draw_pdf
from tests.unit.test_pdf_text import read, rows

ITEMS = ["Hall", "Dinner", "Dessert", "Staff", "Music", "Flowers", "Lights", "Chairs", "Tables"]
TABLE = [[item, str(10 + 7 * n), f"{9 + 13 * n},{250 + 50 * n}"] for n, item in enumerate(ITEMS)]
TILTS = [0.05, 0.2, 0.5, 1, 1.9]


def crooked_table(tilt_of, page_tilt: float = 0, spacing: float = 13) -> bytes:
    """The table on a page that is turned as a whole, with every word turned a little more."""

    def draw(canvas):
        canvas.translate(300, 400)
        canvas.rotate(page_tilt)
        for row, texts in enumerate(TABLE):
            for column, text in enumerate(texts):
                canvas.saveState()
                canvas.translate(170 * column - 200, 50 - spacing * row)
                canvas.rotate(tilt_of(row, column))
                canvas.drawString(0, 0, text)
                canvas.restoreState()
        canvas.showPage()

    return draw_pdf(draw)


# On a tilted page the widest mix has no angle that is within two degrees of every word.
MIXED = [(tilt, page) for tilt in TILTS for page in (0, 90, 180, 270, 1) if tilt + page % 90 < 2.5]


@pytest.mark.parametrize(("tilt", "page"), MIXED)
def test_mixed_tilts_keep_the_rows(tilt, page):
    chance = random.Random(7)
    data = crooked_table(lambda *_: chance.uniform(-tilt, tilt), page)
    assert rows(data) == TABLE


@pytest.mark.parametrize("page", [0, 90])
@pytest.mark.parametrize("tilt", [*TILTS, *(-tilt for tilt in TILTS)])
def test_a_crooked_column_stays_beside_its_items(tilt, page):
    data = crooked_table(lambda row, column: tilt if column == 2 else 0, page)
    assert rows(data) == TABLE


@pytest.mark.parametrize("turn", [0, 90, 180, 270])
@pytest.mark.parametrize("tilt", [*TILTS, 3, -1, -3])
def test_a_page_tilted_as_a_whole_keeps_its_rows(tilt, turn):
    assert rows(crooked_table(lambda *_: 0, turn + tilt)) == TABLE


def test_words_that_all_lean_the_same_way_stay_in_level_rows():
    chance = random.Random(3)
    assert rows(crooked_table(lambda *_: chance.uniform(0, 1.9))) == TABLE


@pytest.mark.parametrize("page", [0, 90])
def test_more_than_two_degrees_is_another_direction(page):
    # Such as a stamp. Nothing in it is lost or joined, and the level rows stay as they are.
    data = crooked_table(lambda row, column: 3 if row == 4 else 0, page)
    assert rows(data)[:8] == TABLE[:4] + TABLE[5:]
    assert sorted(read(data).split()) == sorted(sum(TABLE, []))


@pytest.mark.parametrize("tilt", [0.2, 1, 1.9])
def test_crooked_pieces_are_never_joined(tilt):
    def draw(canvas):
        for number, x in (("45", 100), ("000", 113.344)):
            canvas.saveState()
            canvas.translate(x, 700)
            canvas.rotate(tilt)
            canvas.drawString(0, 0, number)
            canvas.restoreState()
        # Level text beside them must not make them level.
        canvas.drawString(300, 700, "Hall")
        canvas.drawString(400, 700, "Dinner")
        canvas.showPage()

    assert rows(draw_pdf(draw)) == [["45", "000", "Hall", "Dinner"]]


def test_level_numbers_stay_whole_beside_crooked_words():
    level = "BT /F1 12 Tf 200 {} Td [(45,) 8 (000)] TJ ET "
    crooked = "BT /F1 12 Tf 0.99985 0.01745 -0.01745 0.99985 50 {} Tm (Hall) Tj ET "
    data = content_pdf("".join((level + crooked).format(y, y) for y in range(600, 700, 14)))
    assert rows(data) == [["Hall", "45,000"]] * 8
