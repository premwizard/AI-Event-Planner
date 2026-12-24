"""Turns one PDF page into text whose rows and columns look like the page.

Building the lines is done here, because pypdf can glue neighbouring numbers together. A price must
never gain or lose a digit, so when two pieces may be two numbers they are kept apart.

Runs inside document_reader.py's process and imports nothing from the app but its neighbour
pdf_drawing.py. It uses private parts of pypdf, as that file does.
"""

import math
from collections import Counter
from dataclasses import dataclass
from statistics import median_low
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
# This close to a quarter turn text counts as straight. Only straight pieces are ever joined.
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
    # At a slant the places are less exact, so slanted pieces are never joined.
    straight: bool


class _Slanted(NamedTuple):
    piece: Piece
    angle: float
    straight: bool


def _slanted(piece: Piece) -> _Slanted:
    angle = math.degrees(math.atan2(piece.up, piece.right))
    return _Slanted(piece, angle, abs(angle - _quarter(angle)) <= STRAIGHT)


def _quarter(angle: float) -> float:
    return round(angle / 90) * 90


def _turn(start: float, end: float) -> float:
    """The degrees from one angle to another, the short way round."""
    return (end - start + 180) % 360 - 180


def _place(pieces: list[_Slanted], angle: float) -> list[_Placed]:
    right, up = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    placed = []
    for piece, _, straight in pieces:
        start = piece.x * right + piece.y * up
        baseline = piece.y * right - piece.x * up
        end = start + piece.width
        placed.append(_Placed(piece.text, start, end, baseline, piece.height, straight))
    return placed


def _common_angle(pieces: list[_Slanted]) -> float:
    """The angle most of the text is at or around, which is a quarter turn if that holds as much."""
    amounts = Counter()
    for piece, angle, _ in pieces:
        amounts[round(angle * 10) % 3600] += len(piece.text)

    def text_near(tenth: int, reach: int) -> list[tuple[int, int]]:
        near = range(-reach, reach + 1)
        return [(abs(by), amounts.get((tenth + by) % 3600, 0)) for by in near]

    def held(tenth: int) -> int:
        return sum(amount for _, amount in text_near(tenth, SAME_DIRECTION * 10))

    def rank(tenth: int) -> tuple[int, float]:
        # What is nearer counts for more. Looking twice as far finds the middle of mixed angles.
        reach = 2 * SAME_DIRECTION * 10
        text = sum(amount * (reach - by) for by, amount in text_near(tenth, reach))
        return text, -abs(tenth / 10 - _quarter(tenth / 10))

    # Mixed angles within the reach are 41 at most. The limit keeps a page of all angles quick.
    common = max((tenth for tenth, _ in amounts.most_common(100)), key=rank)
    quarter = _quarter(common / 10) * 10
    return (quarter if held(quarter) >= held(common) else common) / 10


def _in_rows(pieces: list[_Slanted], near: float) -> list[_Placed]:
    """Turned so that the pieces share as few baselines as possible. Words can lean on a level
    page, so their own angle is not always that of the rows."""
    turns = [_turn(near, piece.angle) for piece in pieces]
    angles = (near + median_low(turns), _quarter(near), near + sum(turns) / len(turns))
    step = 2 * SAME * sum(piece.height for piece, _, _ in pieces) / len(pieces) or 1

    def baselines(angle: float) -> int:
        right, up = math.cos(math.radians(angle)) / step, math.sin(math.radians(angle)) / step
        return len({round(piece.y * right - piece.x * up) for piece, _, _ in pieces})

    return _place(pieces, min(dict.fromkeys(angles), key=baselines))


def _directions(pieces: list[Piece]) -> list[list[_Placed]]:
    """What runs the same way, by itself. The usual direction first, then the others as they
    appear."""
    left = [_slanted(piece) for piece in pieces]
    if all(piece.angle == 0 for piece in left):
        return [_place(left, 0)]
    found = []
    while left:
        common = _common_angle(left)
        near = [round(abs(_turn(common, piece.angle)), 1) <= SAME_DIRECTION for piece in left]
        held = [piece for piece, is_near in zip(left, near, strict=True) if is_near]
        left = [piece for piece, is_near in zip(left, near, strict=True) if not is_near]
        level = abs(_turn(0, common)) <= SAME_DIRECTION
        found.append((not level, pieces.index(held[0].piece), _in_rows(held, common)))
    return [placed for *_, placed in sorted(found, key=lambda one: one[:2])]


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
    if not (left.straight and right.straight):
        return False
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


def _whole_words(pieces: list[_Placed]) -> list[_Placed]:
    """Joins what belongs together before the lines are made, so that no other row, or larger text
    beside it, can come in between."""
    rows: list[list[_Placed]] = []
    for piece in sorted(pieces, key=lambda piece: piece.baseline):
        if rows and piece.baseline - rows[-1][-1].baseline <= SAME * piece.height:
            rows[-1].append(piece)
        else:
            rows.append([piece])
    words = []
    for row in rows:
        row.sort(key=lambda piece: piece.start)
        parts, last = [], None
        for piece in row:
            if last and not _belong_together(last, piece):
                words.append(_joined(parts))
                parts = []
            parts.append(piece)
            last = piece
        words.append(_joined(parts))
    return words


def _joined(parts: list[_Placed]) -> _Placed:
    if len(parts) == 1:
        return parts[0]
    return parts[0]._replace(text="".join(part.text for part in parts), end=parts[-1].end)


def _arrange(pieces: list[_Placed]) -> str:
    if not pieces:
        return ""
    start = min(piece.start for piece in pieces)
    width = sum(piece.end - piece.start for piece in pieces)
    # A little less than the average letter, so that columns rarely run into each other.
    letter = width / (1.25 * sum(len(piece.text) for piece in pieces))
    lines = []
    for pieces_of_line in _lines(_whole_words(pieces)):
        line, last = "", None
        for piece in pieces_of_line:
            if last and not _belong_together(last, piece):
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
    return "\n".join(filter(None, map(_arrange, _directions(pieces))))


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
