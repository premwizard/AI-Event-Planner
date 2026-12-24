"""Turns one PDF page into text whose rows and columns look like the page.

Building the lines is done here, because pypdf can glue neighbouring numbers together. A price must
never gain or lose a digit, so when two pieces may be two numbers they are kept apart.

Runs inside document_reader.py's process and imports nothing from the app but its neighbour
pdf_drawing.py. It uses private parts of pypdf, as that file does.
"""

import math
from collections import Counter
from dataclasses import dataclass
from typing import NamedTuple

from pdf_drawing import Drawing, Piece
from pypdf import _page
from pypdf._text_extraction._text_extractor import TextExtraction
from pypdf.errors import LimitReachedError

# All of these are shares of the text height.
# Pieces of a word may be this far apart. A space is about twice as wide.
LETTER_GAP = 0.14
# Digits this close look like one number to a reader too.
DIGIT_GAP = 0.05
# Letters such as "To" may be moved into each other by this much, and digits by half of it.
OVERLAP = 0.2
MARKS = (".", ",")
# More difference than this in height or baseline marks a footnote or raised cents.
SAME = 0.05
# Raised text belongs to the line whose baseline is this near.
SAME_LINE = 0.7
# A page with fewer characters than this is unread when a picture covers this share of it.
LITTLE_TEXT = 100
LARGE_PICTURE = 0.25

# How the endings of 1st, 2nd, 3rd and 4th begin.
ORDINALS = "snrt"
# In degrees. Pieces this close in direction are read together, so a crooked scan keeps its rows.
SAME_DIRECTION = 2
# This close to a quarter turn text counts as straight.
STRAIGHT = 0.1


@dataclass(frozen=True)
class PageContent:
    text: str
    # A picture with little or no text, so what it says is not in the text.
    unread: bool


class NumbersApart(TextExtraction):
    """pypdf's plain text, with a space wherever new text could run into the number before it."""

    _moved = False

    def process_operation(self, operator, operands) -> None:
        if operator != b"Tj":
            self._moved = True
        elif self._moved:
            self._moved = False
            if _in_number((self.text or self.output)[-1:]):
                self.text += " "
        super().process_operation(operator, operands)

    def process_tj_offset(self, offset: float) -> None:
        # Small ones only fit two letters together.
        if abs(offset) > DIGIT_GAP * 1000:
            self._moved = True
        super().process_tj_offset(offset)


_page.TextExtraction = NumbersApart


class _Placed(NamedTuple):
    """A piece of text after its direction was turned to run from left to right."""

    text: str
    start: float
    end: float
    baseline: float
    height: float


class _Direction:
    """Everything on the page that runs the same way."""

    def __init__(self, angle: float) -> None:
        quarter = round(angle / 90) * 90
        self.straight = abs(angle - quarter) <= STRAIGHT
        self.angle = quarter if self.straight else angle
        self.right = math.cos(math.radians(self.angle))
        self.up = math.sin(math.radians(self.angle))
        self.pieces: list[_Placed] = []

    def holds(self, angle: float) -> bool:
        apart = abs((angle - self.angle + 180) % 360 - 180)
        # Straight text is kept apart from the rest, because only its pieces may be joined.
        return apart <= (STRAIGHT if self.straight else SAME_DIRECTION)

    def add(self, piece: Piece) -> None:
        start = piece.x * self.right + piece.y * self.up
        baseline = piece.y * self.right - piece.x * self.up
        end = start + piece.width
        self.pieces.append(_Placed(piece.text, start, end, baseline, piece.height))


def _directions(pieces: list[Piece]) -> list[_Direction]:
    """The usual direction first, then the others as they appear."""
    usual = _Direction(0)
    found = [usual]
    for piece in pieces:
        if piece.up == 0 and piece.right > 0:
            usual.add(piece)
            continue
        angle = math.degrees(math.atan2(piece.up, piece.right))
        direction = next((one for one in found if one.holds(angle)), None)
        if direction is None:
            direction = _Direction(angle)
            found.append(direction)
        direction.add(piece)
    return found


def _in_number(character: str) -> bool:
    return character.isdigit() or character in MARKS


def _lines(pieces: list[_Placed]) -> list[list[_Placed]]:
    """From top to bottom, each from left to right."""
    lines: list[list[_Placed]] = []
    main = None
    for piece in sorted(pieces, key=lambda piece: piece.baseline, reverse=True):
        if main and main.baseline - piece.baseline <= SAME_LINE * min(main.height, piece.height):
            lines[-1].append(piece)
            # A raised digit comes first, but the price below it sets the line.
            if piece.height > main.height:
                main = piece
        else:
            lines.append([piece])
            main = piece
    return [sorted(line, key=lambda piece: piece.start) for line in lines]


def _belong_together(left: _Placed, right: _Placed) -> bool:
    """Whether two neighbours are parts of one word or number."""
    gap, before, after = right.start - left.end, left.text[-1], right.text[0]
    if before.isdigit() and after in ORDINALS and abs(gap) <= LETTER_GAP * left.height:
        # A raised "th" cannot change a number, and dates are looked for as "28th".
        return True
    height = max(left.height, right.height)
    if abs(left.height - right.height) > SAME * height:
        return False
    if abs(left.baseline - right.baseline) > SAME * height:
        return False
    if not (_in_number(before) and _in_number(after)):
        return -OVERLAP * height <= gap <= LETTER_GAP * height
    # A comma or point does not start a number, and some fonts move it under the digit before it.
    overlap = OVERLAP if before.isdigit() and after in MARKS else OVERLAP / 2
    return -overlap * height <= gap <= DIGIT_GAP * height


def _arrange(pieces: list[_Placed], straight: bool) -> str:
    if not pieces:
        return ""
    start = min(piece.start for piece in pieces)
    width = sum(piece.end - piece.start for piece in pieces)
    # A little less than the average letter, so that columns rarely run into each other.
    letter = width / (1.25 * sum(len(piece.text) for piece in pieces))
    lines = []
    for pieces_of_line in _lines(pieces):
        line, last = "", None
        for piece in pieces_of_line:
            # At a slant the places are less exact, so nothing is joined.
            if last and not (straight and _belong_together(last, piece)):
                far = piece.start - last.end > piece.height
                column = int((piece.start - start) // letter) if far and letter > 0 else 0
                spaced = line[-1:].isspace() or piece.text[0].isspace()
                line += " " * max(0 if spaced else 1, min(column - len(line), 200))
            line += piece.text
            last = piece
        if line.strip():
            lines.append(line)
    return "\n".join(lines)


def arrange(pieces: list[Piece]) -> str:
    """Each direction by itself, because rows that run up the page are not rows of the page."""
    texts = (_arrange(one.pieces, one.straight) for one in _directions(pieces))
    return "\n".join(filter(None, texts))


def _letters(text: str) -> Counter:
    return Counter("".join(text.replace("\ufffd", "").split()))


def read_page(page) -> PageContent:
    plain = page.extract_text()
    try:
        drawing = Drawing(page)
        text = "\n".join(filter(None, map(arrange, drawing.blocks)))
    except (MemoryError, LimitReachedError):
        raise
    except Exception:
        # Mistakes in the file that only the plain reading forgives. It loses the rows.
        return PageContent(plain, unread=False)
    # Never lose any of the text, whatever the reason.
    if _letters(plain) - _letters(text):
        text = plain
    length = len("".join(text.split()))
    area = abs(float(page.cropbox.width) * float(page.cropbox.height))
    if length == 0:
        return PageContent(text, unread=drawing.covered > 0)
    return PageContent(text, length < LITTLE_TEXT and drawing.covered >= LARGE_PICTURE * area)
