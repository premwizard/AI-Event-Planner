"""Takes the [1] marks out of an answer while it arrives, and remembers their numbers."""

import re

# With the spaces before it, so that "due in March [1]." becomes "due in March.".
MARK = re.compile(r"[ \t]*\[\s*(\d{1,3}(?:\s*,\s*\d{1,3})*)\s*\]")
# The end of a piece that may still become a mark. Limited, so that text is never held for long.
UNFINISHED = re.compile(r"[ \t]*(?:\[[\d\s,]{0,30})?$")


class CitedText:
    """One answer, piece by piece. A mark may be split over two of them."""

    def __init__(self):
        self.text = ""
        self.cited: set[int] = set()
        self._held = ""

    def add(self, piece: str) -> str:
        """What can be shown now."""
        text = self._without_marks(self._held + piece)
        cut = UNFINISHED.search(text).start()
        self._held = text[cut:]
        self.text += text[:cut]
        return text[:cut]

    def finish(self) -> str:
        """What was held back and turned out to be no mark."""
        rest, self._held = self._held, ""
        self.text += rest
        return rest

    def _without_marks(self, text: str) -> str:
        for match in MARK.finditer(text):
            self.cited.update(int(number) for number in match[1].split(","))
        return MARK.sub("", text)
