"""Cuts the pages of a document into passages small enough to search.

Three steps: lines are grouped into headings, rows and paragraphs; paragraphs are split into
sentences; sentences are packed into passages, one section at a time. When it is not clear whether
a line goes on, it is joined to the next, as a cut in the middle of a sentence does more harm.
"""

import re
import unicodedata
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass

from app.services.document_text import PageText

LINE = re.compile(r"\S[^\n]*")
PRINTED = re.compile(r"\S")
CURRENCY = r"(?:₹|[$€£]|\b(?:Rs|INR|USD|EUR|GBP|AED)\b\.?|रु\.?|रुपये)"
# An amount with its currency: "Rs. 5,000", "1,45,000", "5 000", also when wrapped before the
# number or before "000".
AMOUNT = re.compile(
    rf"(?:{CURRENCY}\s{{0,3}})?(?<!\d)\d++"
    r"(?:[.,:/-]\d++|[ \u00a0\u202f]\d{3}(?!\d)|\n000(?!\d))*+(?:\s?%|/-)?",
    re.IGNORECASE,
)
# The end of a sentence. The look-behind keeps a long row of dots from being read again and again.
STOP = re.compile(r"(?<![.!?।॥…])([.!?।॥…]++)[\"'”’)\]]*+(?=\s)")
ABBREVIATIONS = frozenset(
    "rs no nos mr mrs ms dr st approx incl excl e.g i.e etc ltd pvt co qty vs min max tel ph "
    "रु डॉ श्री".split()
)
# A line that ends like this goes on in the next one.
GOES_ON = re.compile(
    rf"(?:[,(&/–-]|{CURRENCY}|(?:^|\s)(?:a|an|the|of|to|and|or|for|by|with|in|at|from|is|are|per|"
    r"का|की|के|को|से|में|और|या))$",
    re.IGNORECASE,
)
BULLET = re.compile(r"[-–•*●▪]\s+|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]\s+", re.IGNORECASE)
# "4.2 Payment", but also "6.50 Per bottle": see _marker.
CLAUSE = re.compile(r"(?:(?:section|clause)\s+)?(\d{1,2}(?:\.\d{1,2})+)[.)]?\s+", re.IGNORECASE)
COLUMNS = re.compile(r"\S(?:\t| {2,}|\s*\|\s*)\S")
ENDS_IN_NUMBER = re.compile(r"\d\s?(?:/-|%|\))?$")


@dataclass(frozen=True)
class Chunk:
    page: int
    position: int
    text: str
    heading: str | None

    @property
    def text_with_heading(self) -> str:
        """What to embed. This, not the text alone, is what stays within max_size."""
        return _with_heading(self.text, self.heading)


@dataclass(frozen=True)
class _Unit:
    """A heading, a row or a sentence, as a place on the page."""

    start: int
    end: int
    is_heading: bool = False


def _with_heading(text: str, heading: str | None) -> str:
    return text if heading is None or heading in text else f"{heading}\n{text}"


def _marker(line: str, fresh: bool) -> int:
    """The depth of the number or bullet that starts a line: 1 for "4.", 2 for "4.2", 0 for none.

    A decimal number is a price ("6.00 per bottle") unless the line before has ended (fresh), no
    small letter follows, and its parts look like counting: no "00" or "50".
    """
    if clause := CLAUSE.match(line):
        parts = clause[1].split(".")
        like_price = int(parts[-1]) >= 20 or any(int(part[0]) == 0 for part in parts)
        is_price = not fresh or like_price or line[clause.end() :][:1].islower()
        return 0 if is_price else len(parts)
    return 1 if BULLET.match(line) else 0


def _is_row(line: str) -> bool:
    return bool(ENDS_IN_NUMBER.search(line) or COLUMNS.search(line))


def _ends_in_abbreviation(line: str) -> bool:
    # The slice keeps this quick on a line of a million letters.
    word = line[-20:].split()[-1].rstrip(".").lstrip("(").lower()
    return line.endswith(".") and (word in ABBREVIATIONS or (len(word) == 1 and word.isalpha()))


def _ends_sentence(line: str) -> bool:
    return line[-1] in ".!?।॥:;" and not _ends_in_abbreviation(line)


def _breaks(line: str, following: str, width: int) -> bool:
    """Whether the second line starts something new, and is not the first one going on."""
    if GOES_ON.search(line[-20:]) or _ends_in_abbreviation(line):
        return False
    if re.match(r"000(?!\d)", following) or following[0].islower():
        return bool(BULLET.match(following))
    if _is_row(line) and _is_row(following):
        return True
    # A wrapped line is full: the next word did not fit. Letters differ in width, hence the 0.8.
    is_short = len(line) + 1 + len(following.split(maxsplit=1)[0]) <= 0.8 * width
    return is_short or _marker(following, fresh=_ends_sentence(line)) > 0


def _looks_like_heading(line: str, fresh: bool, after_blank: bool, following: str) -> bool:
    if not fresh or len(line) > 80 or len(line.split()) > 8:
        return False
    if line[-1] in ".,;!?।" or _is_row(line) or GOES_ON.search(line):
        return False
    if following[:1].islower() or not any(character.isalpha() for character in line):
        return False
    if depth := _marker(line, fresh):
        # "a)" and bullets are items. So is a number when the next line has one of the same depth.
        is_numbered = re.match(r"\(?\d|section|clause", line, re.IGNORECASE)
        return is_numbered is not None and _marker(following, True) != depth
    if line.startswith("#") or line.endswith(":") or (line.isupper() and len(line) > 3):
        return True
    # A title: alone above something longer.
    return after_blank and not line[0].islower() and len(following) > 1.5 * len(line)


def _paragraphs(text: str) -> Iterator[_Unit]:
    """Headings, and everything else in pieces that begin and end with a line."""
    spans = [(m.start(), m.start() + len(m[0].rstrip())) for m in LINE.finditer(text)]
    lines = [text[start:end] for start, end in spans]
    # Whether an empty line, or the top of the page, comes before each line.
    blank = [
        i == 0 or text.count("\n", spans[i - 1][1], spans[i][0]) > 1 for i in range(len(spans))
    ]
    widths: list[int] = []
    for i, line in enumerate(lines):
        widths.append(len(line) if blank[i] else max(widths[-1], len(line)))
    for i in reversed(range(len(lines) - 1)):
        if not blank[i + 1]:
            widths[i] = widths[i + 1]

    begins = [blank[i] or _breaks(lines[i - 1], lines[i], widths[i]) for i in range(len(lines))]
    headings: list[bool] = []
    for i, line in enumerate(lines):
        fresh = begins[i] or headings[i - 1] or _ends_sentence(lines[i - 1])
        following = lines[i + 1] if i + 1 < len(lines) else ""
        # The last item of a list, or a paragraph in capitals.
        goes_with_list = not blank[i] and not headings[-1] and _marker(lines[i - 1], True)
        is_item = goes_with_list and goes_with_list == _marker(line, True)
        is_plain = is_item or headings[-3:] == [True] * 3
        headings.append(not is_plain and _looks_like_heading(line, fresh, blank[i], following))

    first = 0
    for i in range(1, len(lines) + 1):
        if i == len(lines) or begins[i] or headings[i] or headings[i - 1]:
            yield _Unit(spans[first][0], spans[i - 1][1], headings[first])
            first = i


def _units(text: str) -> Iterator[_Unit]:
    """Paragraphs taken apart into sentences."""
    for paragraph in _paragraphs(text):
        if paragraph.is_heading:
            yield paragraph
            continue
        start = paragraph.start
        for stop in STOP.finditer(text, start, paragraph.end):
            before = text[max(start, stop.start() - 20) : stop.end(1)]
            # The number of an item ("1."), or dots that lead to a price.
            if BULLET.fullmatch(before + " ") or len(stop[1]) > 3 or _ends_in_abbreviation(before):
                continue
            following = PRINTED.search(text, stop.end(), paragraph.end)
            if following and not following[0].islower():
                yield _Unit(start, stop.end())
                start = following.start()
        yield _Unit(start, paragraph.end)


def _splits_letter(text: str, place: int) -> bool:
    """Whether a cut here would part a letter from its marks, or a joined Hindi pair."""
    before, after = text[place - 1], text[place]
    joins = before == "\u200d" or unicodedata.combining(before) == 9
    return joins or after in "\u200c\u200d" or unicodedata.category(after).startswith("M")


def _best_cut(text: str, floor: int, limit: int) -> int:
    """Where to cut a sentence that is too long: after floor, and at limit at the latest."""
    # A little more than the window, to see an amount that crosses its end.
    amounts = [m.span() for m in AMOUNT.finditer(text, floor, min(len(text), limit + 40))]

    def allowed(place: int) -> bool:
        return not any(start < place < end for start, end in amounts)

    middle = (floor + limit) // 2
    # The end of a line, then of a part of the sentence, then of any word.
    for pattern, lowest in ((r"\s*\n", middle), (r"(?<=[,;:])\s", middle), (r"\s", floor + 1)):
        places = [floor + m.start() for m in re.finditer(pattern, text[floor : limit + 1])]
        if places := [place for place in places if place >= lowest and allowed(place)]:
            return places[-1]
    # One endless word: between letters, and through an amount only if nothing else is left.
    for check in (allowed, lambda place: True):
        for place in range(limit, floor, -1):
            if check(place) and not _splits_letter(text, place):
                return place
    return max(limit, floor + 1)


@dataclass(frozen=True)
class _Packer:
    """Packs the units of one section into passages."""

    text: str
    heading: str | None
    max_size: int
    overlap: int
    measure: Callable[[str], int]

    def _fits(self, start: int, end: int) -> bool:
        return self.measure(_with_heading(self.text[start:end], self.heading)) <= self.max_size

    def _reach(self, start: int, end: int) -> int:
        """How far a passage from start can go. Never measures much more than one passage."""
        good, step = start, 8 * self.max_size
        while (bad := min(end, start + step)) and self._fits(start, bad):
            if bad == end:
                return end
            good, step = bad, 2 * step
        while bad - good > 1:
            middle = (good + bad) // 2
            good, bad = (middle, bad) if self._fits(start, middle) else (good, middle)
        return good

    def _repeats(self, last: _Unit, unit: _Unit) -> bool:
        """Whether the last sentence is short enough to be said again before the next one."""
        size = self.measure(self.text[last.start : last.end])
        return size <= self.overlap and self._fits(last.start, unit.end)

    def pack(self, start: int, floor: int, units: Sequence[_Unit]) -> Iterator[tuple[int, int]]:
        """Passages from start on. The first is not cut before floor, where its heading is over."""
        end = last = None
        for unit in units:
            if self._reach(start, unit.end) < unit.end and end is not None:
                yield start, end
                # A sentence that was the whole passage is not repeated.
                repeat = last and last.start > start and self._repeats(last, unit)
                start = floor = last.start if repeat else unit.start
            last = unit
            while (reach := self._reach(start, unit.end)) < unit.end:
                cut = _best_cut(self.text, floor, max(reach, floor + 1))
                yield start, cut
                start = floor = PRINTED.search(self.text, cut).start()
                last = None  # What is left is no whole sentence.
            end = unit.end
        if end is not None:
            yield start, end


def _sections(units: Sequence[_Unit]) -> Iterator[tuple[list[_Unit], list[_Unit]]]:
    """Headings in a row with what stands below them."""
    headings: list[_Unit] = []
    body: list[_Unit] = []
    for unit in units:
        if unit.is_heading and body:
            yield headings, body
            headings, body = [], []
        (headings if unit.is_heading else body).append(unit)
    if units:
        yield headings, body


def chunk_pages(
    pages: Sequence[PageText],
    *,
    max_size: int,
    overlap: int,
    measure: Callable[[str], int] = len,
) -> list[Chunk]:
    """Passages in reading order, each an exact piece of one page.

    A section goes on over a page break, so its heading does too. Only a heading at the very end
    of a page stands alone, because a passage cannot cover two pages.
    """
    chunks: list[Chunk] = []
    heading: str | None = None
    for page in pages:
        text = page.text
        for headings, body in _sections(list(_units(text))):
            floor = (headings or body)[0].start
            if headings:
                heading = text[headings[-1].start : headings[-1].end].strip("#: ")
                if measure(text[floor : headings[-1].end]) > max_size // 2:
                    # Too long to stand above every passage, so it is text like any other.
                    heading, headings, body = None, [], headings + body
            start, floor = floor, (body or headings)[0].start
            packer = _Packer(text, heading, max_size, overlap, measure)
            for begin, end in packer.pack(start, floor, body or headings):
                chunks.append(Chunk(page.number, len(chunks), text[begin:end], heading))
    return chunks
