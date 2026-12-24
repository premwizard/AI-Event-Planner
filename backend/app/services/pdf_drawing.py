"""Follows the drawing commands of one PDF page and notes every piece of text with its place.

Part of the reader that starts in document_reader.py. It imports nothing from the app, and uses
private parts of pypdf: tests/unit/test_pdf_text.py shows whether an upgrade changed them.
"""

import math
from typing import NamedTuple

from pypdf import _page
from pypdf._text_extraction import mult
from pypdf._text_extraction._layout_mode._fixed_width_page import resolve_font
from pypdf.errors import LimitReachedError
from pypdf.generic import ContentStream, DictionaryObject, StreamObject

# Forms can hold forms, so a small file could ask for endless work.
MAX_FORMS = 10_000
UPRIGHT = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]
TURNS = {
    90: [0.0, -1.0, 1.0, 0.0, 0.0, 0.0],
    180: [-1.0, 0.0, 0.0, -1.0, 0.0, 0.0],
    270: [0.0, 1.0, -1.0, 0.0, 0.0, 0.0],
}


class Piece(NamedTuple):
    """Text written in one go, and where it is on the page as the reader sees it."""

    text: str
    x: float
    y: float
    # The direction in which it runs: (1, 0) is to the right, (0, 1) is up the page.
    right: float
    up: float
    width: float
    height: float


class Pen:
    """Follows the drawing commands of a page or form: where the pen is, and what it writes.

    pypdf's own version forgets to move on after a piece of text, and to end wide letter spacing.
    """

    def __init__(self, matrix: list[float], fonts: dict) -> None:
        self.fonts = fonts
        self.pieces: list[Piece] = []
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
        place = mult(self.line, self.page)
        for part in parts:
            if isinstance(part, (int, float)):
                self.along -= part / 1000 * self.size * self.spacing["Tz"] / 100
            elif isinstance(part, (str, bytes)) and part:
                self.write(part, place)

    def write(self, part: str | bytes, place: list[float]) -> None:
        font, text = self.font, part
        codes = part
        if isinstance(part, bytes):
            codes = font.decode(part)
            text = "".join(font.get_unicode_characters(codes))
        # Thousandths of the units that the text is placed in.
        width = font.get_advance(
            codes,
            font_size=self.size,
            character_spacing=self.spacing["Tc"],
            word_spacing=self.spacing["Tw"],
            horizontal_scaling=self.spacing["Tz"] / 100,
        )
        if not font.interpretable and not font.encoding:
            # The font is missing from the file, so nobody knows what these are.
            text = "\ufffd" * len(text)
        if text:
            self.pieces.append(self.measure(text, width / 1000, place))
        self.along += width / 1000

    def measure(self, text: str, width: float, place: list[float]) -> Piece:
        a, b, c, d, x, y = place
        # The length of a step along the line, and which way it goes.
        step = math.hypot(a, b)
        right, up = (a / step, b / step) if step else (1.0, 0.0)
        if self.size * self.spacing["Tz"] < 0:
            # A negative size writes backwards and upside down, which is a half turn.
            right, up, width = -right, -up, -width
        rise = self.spacing["Ts"]
        x, y = x + self.along * a + rise * c, y + self.along * b + rise * d
        # Upright height, also for letters that lean.
        height = abs(self.size * (a * d - b * c)) / step if step else 0.0
        return Piece(text, x, y, right, up, width * step, height)


class Drawing:
    """Collects the text of a page and of each form on it, and how much the pictures cover."""

    def __init__(self, page) -> None:
        self.pdf = page.pdf
        # The page itself first, then each form.
        self.blocks: list[list[Piece]] = []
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
        pen = Pen(matrix, _page._create_fonts(_page._get_font_resources(resources)))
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
