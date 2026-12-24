"""What a page's text looks like: rows stay rows, and no number gains or loses a digit."""

import pytest

from app.services.document_text import DocumentError, Limits, read_document
from tests.unit.pdf_helpers import content_pdf, draw_pdf, make_pdf, picture_page, rewrite, write


def read(data: bytes) -> str:
    return read_document(data, Limits())[0].text


def rows(data: bytes) -> list[list[str]]:
    return [line.split() for line in read(data).split("\n")]


def stamped(pieces) -> bytes:
    """The pieces below a letterhead, which is a form object as in most templates."""

    def draw(canvas):
        canvas.beginForm("letterhead")
        write(canvas, [(50, 760, "Green Fork Kitchen")])
        canvas.endForm()
        canvas.doForm("letterhead")
        write(canvas, pieces)
        canvas.showPage()

    return draw_pdf(draw)


# Helvetica 12: a digit is 6.672 wide, so 45000 ends 33.36 after it starts.
@pytest.mark.parametrize("gap", [1, 1.3, 1.9, 3, 20])
@pytest.mark.parametrize("page", [make_pdf, stamped])
@pytest.mark.parametrize("right_first", [False, True])
def test_neighbouring_numbers_are_never_joined(gap, page, right_first):
    pieces = [(100.2, 700, "45000"), (133.56 + gap, 700, "12000")]
    data = page(pieces[::-1] if right_first else pieces)
    assert ["45000", "12000"] in rows(data)


@pytest.mark.parametrize("mark", [",", "."])
def test_a_mark_may_be_moved_under_the_digit_before_it(mark):
    # As San Francisco and Futura do after a 7.
    data = content_pdf(f"BT /F1 12 Tf 50 700 Td [(5{mark}887) 139 ({mark}939)] TJ ET")
    assert read(data).split() == [f"5{mark}887{mark}939"]


def test_numbers_beside_larger_text_stay_whole():
    # The large text stands between two small rows, which therefore end up on one line.
    small = "/F1 6 Tf 1 0 0 1 {} {} Tm ({}) Tj "
    pieces = [(50, 700, "5"), (53.3, 700, ",887"), (51, 694, "12"), (57.7, 694, ",400")]
    row = "".join(small.format(*piece) for piece in pieces)
    text = read(content_pdf(f"BT {row} /F1 14 Tf 1 0 0 1 200 696 Tm (Total) Tj ET"))
    assert sorted(text.split()) == ["12,400", "5,887", "Total"]


def test_overlapping_digits_are_not_joined():
    data = content_pdf("BT /F1 12 Tf 50 700 Td [(45000) 139 (12000)] TJ ET")
    assert read(data).split() == ["45000", "12000"]


def test_a_table_below_a_letterhead_keeps_its_rows():
    columns = [(50, "Hall Dinner Staff"), (200, "45,000 12,000 8,000"), (300, "2 180 8")]
    pieces = [
        (x, 700 - 20 * row, word) for x, words in columns for row, word in enumerate(words.split())
    ]
    found = rows(stamped(pieces))
    assert ["Hall", "45,000", "2"] in found
    assert ["Dinner", "12,000", "180"] in found
    assert ["Staff", "8,000", "8"] in found
    assert ["Green", "Fork", "Kitchen"] in found


def test_text_in_forms_is_found_at_any_depth():
    def draw(canvas):
        canvas.beginForm("inner")
        write(canvas, [(50, 700, "Hall"), (200, 700, "45,000")])
        canvas.endForm()
        canvas.beginForm("outer")
        canvas.doForm("inner")
        canvas.endForm()
        canvas.doForm("outer")
        canvas.showPage()

    assert rows(draw_pdf(draw)) == [["Hall", "45,000"]]


@pytest.mark.parametrize("raised", ["2", "50"])
@pytest.mark.parametrize("size", [12, 7])
@pytest.mark.parametrize("one_block", [False, True])
def test_raised_digits_do_not_join_the_price(raised, size, one_block):
    def draw(canvas):
        if one_block:
            text = canvas.beginText(50, 700)
            text.textOut("2,70,000")
            text.setFont("Helvetica", size)
            text.setRise(4)
            text.textOut(raised)
            canvas.drawText(text)
        else:
            write(canvas, [(50, 700, "2,70,000")])
            canvas.setFont("Helvetica", size)
            write(canvas, [(50 + canvas.stringWidth("2,70,000", "Helvetica", 12), 704, raised)])
        canvas.showPage()

    assert read(draw_pdf(draw)).split() == ["2,70,000", raised]


def test_smaller_digits_on_the_same_line_do_not_join_the_price():
    data = content_pdf("BT /F1 12 Tf 50 700 Td ($45) Tj /F1 7 Tf (50) Tj ET")
    assert read(data).split() == ["$45", "50"]


@pytest.mark.parametrize("ending", ["(th) Tj", "(t) Tj (h) Tj"])
def test_a_raised_ending_stays_with_its_day(ending):
    data = content_pdf(
        f"BT /F1 12 Tf 50 700 Td (28) Tj /F1 7 Tf 4 Ts {ending} /F1 12 Tf 0 Ts ( May 2027) Tj ET"
    )
    assert read(data) == "28th May 2027"


def test_a_number_in_several_pieces_stays_whole():
    data = content_pdf("BT /F1 12 Tf 50 700 Td [(2,7) 8 (0,0) -8 (00)] TJ (.50) Tj ET")
    assert read(data).split() == ["2,70,000.50"]


def test_spacing_ends_with_the_block_that_set_it():
    # The first number must not seem to reach the second because of the earlier wide spacing.
    data = content_pdf(
        "q BT /F1 12 Tf 6.672 Tc 50 740 Td (Rates) Tj ET Q "
        "BT /F1 12 Tf 50 700 Td (45000) Tj ET BT /F1 12 Tf 116.72 700 Td (12000) Tj ET"
    )
    assert ["45000", "12000"] in rows(data)


@pytest.mark.parametrize("numbers", [("45000", "12000"), ("2,70,000", "2")])
@pytest.mark.parametrize("move", ["34 0 Td", "-90 0 Td", "0 0 Td", "4 Ts"])
def test_plain_text_as_the_last_resort_does_not_join_numbers(numbers, move):
    # No font is ever chosen, which only the plain reading accepts.
    first, second = numbers
    data = content_pdf(f"BT 50 700 Td ({first}) Tj {move} ({second}) Tj ET")
    assert read(data).split() == [first, second]


def test_plain_text_as_the_last_resort_keeps_whole_numbers():
    data = content_pdf("BT 50 700 Td [(45) 5 (000)] TJ (.50) Tj ET")
    assert read(data).split() == ["45000.50"]


@pytest.mark.parametrize("turn", [90, 180, 270])
def test_turned_pages_keep_their_rows(turn):
    # Drawn so that it reads upright once the page is turned.
    matrix = {90: "0 1 -1 0 600 0", 180: "-1 0 0 -1 600 800", 270: "0 -1 1 0 0 800"}[turn]
    data = content_pdf(
        f"{matrix} cm BT /F1 12 Tf 50 500 Td (Hall) Tj 200 0 Td (45,000) Tj "
        "-200 -20 Td (Staff) Tj 200 0 Td (8,000) Tj ET"
    )
    turned = rewrite(data, lambda writer: writer.pages[0].rotate(turn))
    assert rows(turned) == [["Hall", "45,000"], ["Staff", "8,000"]]


LETTER = [(50, 700 - 20 * n, "Thank you for asking us to cater the wedding.") for n in range(4)]
FOOTER = [(50, 20, "Scanned by CamScanner")]


def unread(*pages) -> list[int]:
    """Each page is the arguments of picture_page."""

    def draw(canvas):
        for page in pages:
            picture_page(canvas, *page)

    return [page.number for page in read_document(draw_pdf(draw), Limits()) if page.unread]


def test_pages_that_are_pictures_are_reported():
    logo = (80, 60)
    assert unread((LETTER, logo), (FOOTER,), ((),), (LETTER,)) == [2, 3]


def test_a_logo_beside_a_short_quote_is_not_an_unread_page():
    assert unread(([(50, 700, "Hall hire 45,000")], (80, 60))) == []


STAMP = [(50, 20, "Scanned 24.12.2026 at 10:33, page 1 of 3, call +91 98765 43210")]
NO_AMOUNTS = ["24/12/2026", "24-12-26", "Page 2/3 - all", "TOP 10", "10 all pages", "2 try again"]
NO_AMOUNTS += ["+91-22-2345 6789", "Page 3/-/A", "Form 12 Eurostar"]


@pytest.mark.parametrize(
    "pieces", [(), FOOTER, STAMP, *([(50, 20, words)] for words in NO_AMOUNTS)]
)
def test_a_scan_is_refused_even_with_a_typed_footer(pieces):
    with pytest.raises(DocumentError) as caught:
        unread((pieces,), (pieces,))
    assert caught.value.code == "image_only"


AMOUNTS = ["2,70,000", "45000", "45 000", "450.00", "1.234,50", "$45"]
AMOUNTS += [
    "2,70,000/-",
    "45,000/-",
    "450/-",
    "450 EUR",
    "450 \u20ac",
    "450\u20ac",
    "AED 450",
    "450 inr",
]


@pytest.mark.parametrize("amount", AMOUNTS)
def test_a_short_quote_on_a_picture_is_read_and_marked(amount):
    """All of it may have been read, or a price in the picture may be missing: so look at it."""
    data = draw_pdf(lambda canvas: picture_page(canvas, [(50, 700, f"Grand total {amount}")]))
    [page] = read_document(data, Limits())
    assert (page.text.split(), page.unread) == (["Grand", "total", *amount.split()], True)


def test_a_picture_inside_a_form_counts():
    def draw(canvas):
        canvas.beginForm("scan")
        picture_page_without_end(canvas)
        canvas.endForm()
        canvas.doForm("scan")
        canvas.showPage()

    with pytest.raises(DocumentError) as caught:
        read_document(draw_pdf(draw), Limits())
    assert caught.value.code == "image_only"


def picture_page_without_end(canvas) -> None:
    from tests.unit.pdf_helpers import SIZE, picture

    canvas.drawImage(picture(), 0, 0, *SIZE)
    write(canvas, FOOTER)
