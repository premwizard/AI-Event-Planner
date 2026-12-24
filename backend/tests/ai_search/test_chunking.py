import random
import re
import time
import unicodedata

import pytest

from app.ai.chunking import chunk_pages
from app.services.document_text import PageText

CONTRACT = """BANQUET AGREEMENT

This agreement is between Shalimar Caterers Pvt. Ltd. and Priya Sharma. It covers the wedding
dinner on 14 February 2027 at the main hall. Water is charged by the bottle at a rate of
6.00 per bottle and is not part of the price of the menu.

1. Payment terms
The total price is Rs. 5,40,000 for 300 guests. A deposit of Rs. 1,45,000 is due on signing.
The rest is due 7 days before the event. Late payments cost 2% a month.

2. Cancellation
The deposit is not refunded. If you cancel less than 30 days before the event, half of the
total price is due!

3. Prices
Dinner per guest          1,800
Hall hire                 50,000
Lights and sound          35 000
"""

HINDI = """भुगतान की शर्तें

कुल राशि ₹5,40,000 है। अग्रिम राशि ₹1,45,000 हस्ताक्षर के समय देनी होगी। शेष राशि कार्यक्रम से सात
दिन पहले देनी होगी।

२. रद्द करना
अग्रिम राशि वापस नहीं की जाएगी। तीस दिन से कम समय में रद्द करने पर आधी राशि देनी होगी।
"""


def chunk(text, max_size=200, overlap=0, **options):
    return chunk_pages([PageText(1, text)], max_size=max_size, overlap=overlap, **options)


def texts(*args, **options):
    return [passage.text for passage in chunk(*args, **options)]


def check_covered(page, passages, overlap=0):
    """Each passage is found in order, and only white space lies between them."""
    covered = start = 0
    for passage in passages:
        start = page.index(passage, start)
        assert not page[covered:start].strip()
        covered = max(covered, start + len(passage))
        # The next one starts later than the last, but may repeat some of it.
        start = start + 1 if overlap else covered
    assert not page[covered:].strip()


@pytest.mark.parametrize("text", [CONTRACT, HINDI], ids=["english", "hindi"])
@pytest.mark.parametrize("max_size", [40, 90, 200, 1000])
@pytest.mark.parametrize("overlap", [0, 80])
def test_passages_are_exact_pieces_and_leave_nothing_out(text, max_size, overlap):
    pages = [PageText(1, text), PageText(2, " \n "), PageText(3, text)]
    passages = chunk_pages(pages, max_size=max_size, overlap=overlap)
    for page in pages:
        check_covered(page.text, [p.text for p in passages if p.page == page.number], overlap)
    assert [p.position for p in passages] == list(range(len(passages)))
    assert all(len(p.text_with_heading) <= max_size and p.text.strip() for p in passages)
    assert passages == chunk_pages(pages, max_size=max_size, overlap=overlap)


def test_strange_text_is_still_covered_exactly():
    pieces = ["a", "Rs. ", "5,000", " ", "\n", "\n\n", ". ", "कि", "\u200d", "\u0301", "1.", "A B:"]
    pieces += ["\t", "|", "#", "(", "\xa0", "....", "3.2 Tax\n", "TOTAL\n"]
    chance = random.Random(4)
    for _ in range(400):
        text = "".join(chance.choices(pieces, k=40))
        check_covered(text, texts(text, max_size=chance.choice([1, 5, 20, 60])))


@pytest.mark.parametrize("text", ["", " \n\n\t"])
def test_an_empty_page_has_no_passages(text):
    assert chunk(text) == []


@pytest.mark.parametrize("max_size", range(24, 70))
@pytest.mark.parametrize(
    "amount",
    [
        "5 000",
        "Rs. 5,000",
        "Rs.\n5,000",
        "1,45,000",
        "₹ 1,45,000",
        "₹५,०००",
        "12 500 000",
        "5\n000",
    ],
)
def test_an_amount_is_never_cut(amount, max_size):
    text = f"we agreed that the hall costs {amount} for each evening and {amount} on Sundays"
    assert "".join(texts(text, max_size)).count(amount) == 2


@pytest.mark.parametrize("max_size", range(100, 260, 7))
@pytest.mark.parametrize("text", [CONTRACT, HINDI], ids=["english", "hindi"])
def test_a_sentence_that_fits_is_never_cut(text, max_size):
    sentences = {
        CONTRACT: [
            "This agreement is between Shalimar Caterers Pvt. Ltd. and Priya Sharma.",
            "The total price is Rs. 5,40,000 for 300 guests.",
            "A deposit of Rs. 1,45,000 is due on signing.",
            "Late payments cost 2% a month.",
            "Hall hire                 50,000",
        ],
        HINDI: ["कुल राशि ₹5,40,000 है।", "अग्रिम राशि वापस नहीं की जाएगी।"],
    }
    passages = texts(text, max_size)
    for sentence in sentences[text]:
        assert any(sentence in passage for passage in passages), sentence


def test_a_wrapped_sentence_stays_whole():
    text = (
        "The hall is free.\nIf you cancel less than 30 days\nbefore the event, half is due.\nBye."
    )
    assert texts(text, 65) == [
        "The hall is free.",
        "If you cancel less than 30 days\nbefore the event, half is due.",
        "Bye.",
    ]


@pytest.mark.parametrize("line", ["6.00 per bottle", "6.50 Per bottle", "12.25 Per person"])
def test_a_wrapped_line_that_starts_with_a_price_is_no_clause(line):
    text = f"Drinking water is served at the tables for\n{line}\nand it is not part of the menu."
    (passage,) = chunk(text)
    assert (passage.text, passage.heading) == (text, None)


def test_a_clause_number_starts_a_section():
    text = "4.1 Payment\nHalf is due now.\n4.2 Cancellation\nNo refunds.\n\n५. कर\nकर शामिल है।"
    assert [(p.heading, p.text) for p in chunk(text)] == [
        ("4.1 Payment", "4.1 Payment\nHalf is due now."),
        ("4.2 Cancellation", "4.2 Cancellation\nNo refunds."),
        ("५. कर", "५. कर\nकर शामिल है।"),
    ]


def test_numbered_items_are_not_headings():
    (passage,) = chunk("We bring:\n1. Chairs\n2. Tables\n3. Lamps")
    assert passage.heading == "We bring"
    assert chunk("c) chairs for the guests")[0].heading is None


@pytest.mark.parametrize("max_size", range(40, 200, 3))
@pytest.mark.parametrize("text", [CONTRACT, HINDI], ids=["english", "hindi"])
def test_a_heading_never_ends_a_passage(text, max_size):
    headings = ("AGREEMENT", "Payment terms", "Cancellation", "Prices", "शर्तें", "रद्द करना")
    assert not [p for p in texts(text, max_size, overlap=50) if p.endswith(headings)]


def test_every_passage_of_a_section_knows_its_heading_also_on_the_next_page():
    pages = [
        PageText(1, "Payment terms:\nHalf is due now. The rest is due in May."),
        PageText(2, "No"),
    ]
    passages = chunk_pages(pages, max_size=40, overlap=0)
    assert [p.heading for p in passages] == ["Payment terms"] * 3
    assert passages[1].text_with_heading == "Payment terms\nThe rest is due in May."


def test_overlap_repeats_the_last_whole_sentence():
    text = "One is here. Two is here. Three is here. Four is here."
    assert texts(text, 28, 15) == [
        "One is here. Two is here.",
        "Two is here. Three is here.",
        "Three is here. Four is here.",
    ]


def test_overlap_repeats_the_last_whole_row():
    text = "Hall hire  50,000\nDinner  1,80,000\nLights  35 000"
    assert texts(text, 36, 20) == [
        "Hall hire  50,000\nDinner  1,80,000",
        "Dinner  1,80,000\nLights  35 000",
    ]


def test_overlap_is_left_out_when_it_does_not_fit():
    text = "One is here. Two is here. Three is a much longer one."
    assert texts(text, 28, 15) == ["One is here. Two is here.", "Three is a much longer one."]
    assert texts("One is here. Two is here. Three is here.", 28, 5)[1] == "Three is here."


def test_overlap_does_not_reach_into_another_section():
    text = "PAYMENT\nHalf is due now.\n\nCANCELLATION\nNo refunds."
    assert texts(text, 100, 50) == ["PAYMENT\nHalf is due now.", "CANCELLATION\nNo refunds."]


@pytest.mark.parametrize("max_size", range(1, 12))
def test_a_hindi_letter_keeps_its_marks(max_size):
    word = "क्षत्रियोंकीप्रतिष्ठा" * 3
    for passage in texts(word, max(max_size, 8)):
        assert not unicodedata.category(passage[0]).startswith("M")
        assert not passage.endswith("\u094d")


def test_size_can_be_measured_in_tokens():
    def tokens(text):
        return len(re.findall(r"\w+|[^\w\s]", text))

    passages = chunk(CONTRACT, 30, 10, measure=tokens)
    assert len(passages) > 4
    assert all(tokens(p.text_with_heading) <= 30 for p in passages)


@pytest.mark.parametrize(
    "piece",
    [
        CONTRACT,
        HINDI,
        "word ",
        "x",
        "1",
        ".",
        "! ",
        " \n",
        "a\n",
        "1 000 ",
        "्",
        "TOTAL\n",
        "\t|",
        "Rs. ",
    ],
)
def test_half_a_million_characters_take_under_two_seconds(piece):
    text = (piece * (500_000 // len(piece) + 1))[:500_000]
    started = time.perf_counter()
    chunk(text, 400, 80)
    assert time.perf_counter() - started < 2
