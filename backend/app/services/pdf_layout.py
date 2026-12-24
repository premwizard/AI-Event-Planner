"""Turns one PDF page into text whose rows and columns look like the page.

pypdf finds each piece of text and its place. Building the lines is done here, because pypdf can
glue neighbouring numbers together and leaves out text inside form objects, such as a letterhead.
A price must never gain or lose a digit, so when two pieces may be two numbers they are kept apart.

Runs inside document_reader.py's process and imports nothing from the app. It uses private parts of
pypdf: tests/unit/test_pdf_text.py shows whether an upgrade changed them.
"""

from collections import Counter
from dataclasses import dataclass

from pypdf import _page
from pypdf._text_extraction import mult
from pypdf._text_extraction._layout_mode._fixed_width_page import resolve_font
from pypdf._text_extraction._layout_mode._text_state_params import TextStateParams
from pypdf._text_extraction._text_extractor import TextExtraction
from pypdf.errors import LimitReachedError
from pypdf.generic import ContentStream, DictionaryObject, StreamObject

# All of these are shares of the text height.
# Pieces of a word may be this far apart. A space is about twice as wide.
LETTER_GAP = 0.14
# Digits this close look like one number to a reader too.
DIGIT_GAP = 0.05
# Letters such as "To" may be moved into each other by this much, and digits by half of it.
OVERLAP = 0.2
# More difference than this in height or baseline marks a footnote or raised cents.
SAME = 0.05
# Raised text belongs to the line whose baseline is this near.
SAME_LINE = 0.7
# A page with fewer characters than this is unread when a picture covers this share of it.
LITTLE_TEXT = 100
LARGE_PICTURE = 0.25
# Forms can hold forms, so a small file could ask for endless work.
MAX_FORMS = 10_000

# How the endings of 1st, 2nd, 3rd and 4th begin.
ORDINALS = "snrt"
UPRIGHT = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]
TURNS = {
    90: [0.0, -1.0, 1.0, 0.0, 0.0, 0.0],
    180: [-1.0, 0.0, 0.0, -1.0, 0.0, 0.0],
    270: [0.0, 1.0, -1.0, 0.0, 0.0, 0.0],
}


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


class _Pen:
    """Follows the drawing commands of a page or form: where the pen is, and what it writes.

    pypdf's own version forgets to move on after a piece of text, and to end wide letter spacing.
    """

    def __init__(self, matrix: list[float], fonts: dict) -> None:
        self.fonts = fonts
        self.pieces: list[TextStateParams] = []
        # Pictures and forms by name, each with its place. The page's own pictures have none.
        self.drawn: list[tuple[str | None, list[float]]] = []
        self.page = matrix
        # The start of the line, and how far the text on it has come.
        self.line, self.along = UPRIGHT, 0.0
        self.font, self.size = None, 0.0
        self.spacing = {"Tc": 0.0, "Tw": 0.0, "Tz": 100.0, "TL": 0.0, "Ts": 0.0}
        self.saved: list[tuple] = []

    def follow(self, command: bytes, values) -> None:
        if command in (b"Tj", b"TJ", b"'", b'"'):
            if command != b"Tj" and command != b"TJ":
                self.move(0, -self.spacing["TL"])
            if command == b'"':
                self.spacing |= {"Tw": float(values[0]), "Tc": float(values[1])}
            self.show(values[-1] if command == b"TJ" else values[-1:])
        elif command == b"q":
            self.saved.append((self.page, self.font, self.size, self.spacing.copy()))
        elif command == b"Q" and self.saved:
            self.page, self.font, self.size, self.spacing = self.saved.pop()
        elif command == b"cm":
            self.page = mult([float(value) for value in values], self.page)
        elif command == b"BT":
            self.line, self.along = UPRIGHT, 0.0
        elif command == b"Tm":
            self.line, self.along = [float(value) for value in values], 0.0
        elif command in (b"Td", b"TD"):
            if command == b"TD":
                self.spacing["TL"] = -float(values[1])
            self.move(*values)
        elif command == b"T*":
            self.move(0, -self.spacing["TL"])
        elif command == b"Tf":
            self.font, self.size = resolve_font(self.fonts, values[0]), float(values[1])
        elif command.decode("latin-1") in self.spacing:
            self.spacing[command.decode()] = float(values[0])
        elif command == b"Do":
            self.drawn.append((values[0], self.page))
        elif command == b"INLINE IMAGE":
            self.drawn.append((None, self.page))

    def move(self, x: float, y: float) -> None:
        self.line, self.along = mult([1, 0, 0, 1, float(x), float(y)], self.line), 0.0

    def show(self, parts) -> None:
        if self.font is None:
            raise ValueError("text without a font")
        for part in parts:
            if isinstance(part, (int, float)):
                self.along -= part / 1000 * self.size * self.spacing["Tz"] / 100
            elif isinstance(part, (str, bytes)):
                place = mult(mult([1, 0, 0, 1, self.along, 0], self.line), self.page)
                piece = TextStateParams(part, self.font, self.size, transform=place, **self.spacing)
                self.along += piece.word_tx(piece.value)
                self.pieces.append(piece)


class _Walk:
    """Collects the text of a page and of each form on it, and how much the pictures cover."""

    def __init__(self, page) -> None:
        self.pdf = page.pdf
        self.blocks: list[list[TextStateParams]] = []
        self.covered = 0.0
        self.forms_left = MAX_FORMS
        # The forms being read now, because a form may wrongly hold itself.
        self.open: list[int] = []
        content = page.get("/Contents")
        content = content.get_object() if content is not None else None
        if isinstance(content, (list, StreamObject)):
            turn = TURNS.get(page.rotation % 360, UPRIGHT)
            self._read(content, _page._get_page_resources(page), turn)

    def _read(self, content, resources: DictionaryObject, matrix: list[float]) -> None:
        pen = _Pen(matrix, _page._create_fonts(_page._get_font_resources(resources)))
        for values, command in ContentStream(content, self.pdf, "bytes").operations:
            pen.follow(command, values)
        self.blocks.append(pen.pieces)
        for name, place in pen.drawn:
            self._draw(name, resources, place)

    def _draw(self, name: str | None, resources: DictionaryObject, place: list[float]) -> None:
        things = resources["/XObject"] if name and "/XObject" in resources else {}
        thing = things[name].get_object() if name in things else None
        if name is None or (thing is not None and thing.get("/Subtype") == "/Image"):
            # A picture fills a square of one by one, stretched to its place.
            self.covered += abs(place[0] * place[3] - place[1] * place[2])
        elif isinstance(thing, StreamObject) and id(thing) not in self.open:
            self.forms_left -= 1
            if self.forms_left < 0:
                raise LimitReachedError("too many forms")
            own = [float(number) for number in thing.get("/Matrix", UPRIGHT)]
            self.open.append(id(thing))
            # An old form without resources of its own uses the page's.
            inner = thing.get("/Resources", resources).get_object()
            self._read(thing, inner, mult(own, place))
            self.open.pop()


def _in_number(character: str) -> bool:
    return character.isdigit() or character in (".", ",")


def _height(piece: TextStateParams) -> float:
    return abs(piece.font_height)


def _baseline(piece: TextStateParams) -> float:
    return -piece.ty if piece.flip_vertical else piece.ty


def _text(piece: TextStateParams) -> str:
    # The font is missing from the file, so nobody knows what these are.
    unknown = not piece.font.interpretable and not piece.font.encoding
    return "\ufffd" * len(piece.text) if unknown else piece.text


def _lines(pieces: list[TextStateParams]) -> list[list[TextStateParams]]:
    """From top to bottom, each from left to right."""
    lines: list[list[TextStateParams]] = []
    main = None
    for piece in sorted(pieces, key=_baseline, reverse=True):
        near = SAME_LINE * min(_height(main), _height(piece)) if main else 0
        if main and _baseline(main) - _baseline(piece) <= near:
            lines[-1].append(piece)
            # A raised digit comes first, but the price below it sets the line.
            main = max(main, piece, key=_height)
        else:
            lines.append([piece])
            main = piece
    return [sorted(line, key=lambda piece: piece.tx) for line in lines]


def _belong_together(left: TextStateParams, right: TextStateParams) -> bool:
    """Whether two neighbours are parts of one word or number."""
    gap = right.tx - left.displaced_tx
    ending = left.text[-1].isdigit() and right.text[0] in ORDINALS
    if ending and abs(gap) <= LETTER_GAP * _height(left):
        # A raised "th" cannot change a number, and dates are looked for as "28th".
        return True
    height = max(_height(left), _height(right))
    if abs(_height(left) - _height(right)) > SAME * height:
        return False
    if abs(_baseline(left) - _baseline(right)) > SAME * height:
        return False
    digits = _in_number(left.text[-1]) and _in_number(right.text[0])
    if digits:
        return -OVERLAP / 2 * height <= gap <= DIGIT_GAP * height
    return -OVERLAP * height <= gap <= LETTER_GAP * height


def arrange(pieces: list[TextStateParams]) -> str:
    pieces = [piece for piece in pieces if piece.text]
    if not pieces:
        return ""
    start = min(piece.tx for piece in pieces)
    width = sum(piece.displaced_tx - piece.tx for piece in pieces)
    # A little less than the average letter, so that columns rarely run into each other.
    letter = width / (1.25 * sum(len(piece.text) for piece in pieces))
    lines = []
    for pieces_of_line in _lines(pieces):
        line, last = "", None
        for piece in pieces_of_line:
            if last and not _belong_together(last, piece):
                far = piece.tx - last.displaced_tx > _height(piece)
                column = int((piece.tx - start) // letter) if far and letter > 0 else 0
                spaced = line[-1:].isspace() or piece.text[0].isspace()
                line += " " * max(0 if spaced else 1, min(column - len(line), 200))
            line += _text(piece)
            last = piece
        if line.strip():
            lines.append(line)
    return "\n".join(lines)


def _letters(text: str) -> Counter:
    return Counter("".join(text.replace("\ufffd", "").split()))


def read_page(page) -> PageContent:
    plain = page.extract_text()
    try:
        walk = _Walk(page)
        text = "\n".join(filter(None, map(arrange, walk.blocks)))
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
        return PageContent(text, unread=walk.covered > 0)
    return PageContent(text, length < LITTLE_TEXT and walk.covered >= LARGE_PICTURE * area)
