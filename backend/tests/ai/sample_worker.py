"""The real worker with a stand-in for the AI, for the browser tests: no key and no internet.

It understands only simple quotes: the vendor on the first line, then one line per item that
ends in its amount. Start it like the worker: python -m tests.ai.sample_worker
SAMPLE_READER_SECONDS makes it as slow as a real service, for tests that need a running job.
"""

import asyncio
import os
import re

from app.ai.quote_extraction import QuoteReading
from app.jobs.worker import main
from tests.ai.fake_model import found, item

PRICED = re.compile(r"^(?P<what>.+?)\s+(?P<amount>[\d,]+\.\d\d)$")
KINDS = {
    "dinner": ("catering", "food"),
    "dessert": ("catering", "desserts"),
    "staff": ("catering", "staff"),
    "hall": ("venue", "hire"),
}


def read_lines(text: str) -> QuoteReading:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    answer: dict = {"vendor_name": found(lines[0], lines[0]), "items": []}
    for line in lines[1:]:
        if line.lower().startswith("prices include tax"):
            answer["tax"] = {"included": "yes", "words": line, "page": 1}
        elif match := PRICED.match(line):
            amount = match["amount"].replace(",", "")
            if match["what"].lower() == "total":
                answer["total"] = found(amount, line)
                continue
            kinds = (kind for word, kind in KINDS.items() if word in line.lower())
            category, service = next(kinds, (None, None))
            answer["items"].append(item(match["what"], amount, line, category, service))
        elif line.startswith("Deposit"):
            answer["deposit"] = found(line.split()[-1], line)
    return QuoteReading.model_validate(answer)


class SampleReader:
    def with_structured_output(self, schema, *, include_raw):
        return self

    async def ainvoke(self, messages) -> dict:
        await asyncio.sleep(float(os.environ.get("SAMPLE_READER_SECONDS", "0")))
        pages = re.findall(r'<page number="\d+">\n(.*?)\n</page>', messages[1].content, re.S)
        return {"raw": None, "parsed": read_lines("\n".join(pages)), "parsing_error": None}


if __name__ == "__main__":
    main(SampleReader())
