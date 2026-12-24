"""Stands in for the AI service. Tests decide what it answers, and nothing leaves the machine."""

from langchain_core.exceptions import OutputParserException
from langchain_core.messages import AIMessage

from app.ai.quote_extraction import QuoteReading

QUOTE_TEXT = """Green Fork Kitchen                      18 December 2026
Prices are for 180 guests, in INR.
Seasonal dinner, two courses     180 at 26.00     4,680.00
Dessert table                    180 at 3.00        540.00
Waiting staff, eight people                         960.00
Total                                             6,180.00
A deposit of 50% holds the date.
This offer stands until 28 December 2026.
Final numbers are needed 30 days before the event.
"""


def found(value: str, words: str, page: int = 1) -> dict:
    return {"value": value, "words": words, "page": page}


def item(description, amount, words, category="catering", service="food", page=1, **more) -> dict:
    return {
        "description": description,
        "amount": amount,
        "words": words,
        "category": category,
        "service": service,
        "page": page,
    } | more


def reading(**changes) -> QuoteReading:
    """What a good model answers for QUOTE_TEXT."""
    answer = {
        "vendor_name": found("Green Fork Kitchen", "Green Fork Kitchen"),
        "currency": found("INR", "in INR"),
        "items": [
            item(
                "Seasonal dinner", "4680.00", "Seasonal dinner, two courses 180 at 26.00 4,680.00"
            ),
            item("Dessert table", "540.00", "Dessert table 180 at 3.00 540.00", service="desserts"),
            item("Waiting staff", "960.00", "Waiting staff, eight people 960.00", service="staff"),
        ],
        "total": found("6180.00", "Total 6,180.00"),
        "deposit": found("50%", "A deposit of 50% holds the date."),
        "expires_on": found("2026-12-28", "This offer stands until 28 December 2026."),
        "terms": [found("", "Final numbers are needed 30 days before the event.")],
    }
    return QuoteReading.model_validate(answer | changes)


class FakeModel:
    """Gives its answers one after the other, and repeats the last. An exception is raised.

    `ending` is what the service says about how the answer ended.
    """

    def __init__(self, *answers, ending=None):
        self.answers = list(answers) or [reading()]
        self.ending = ending or {"finish_reason": "STOP", "normalized_finish_reason": "stop"}
        self.prompts: list = []

    def with_structured_output(self, schema, *, include_raw=False):
        self.include_raw = include_raw
        return self

    async def ainvoke(self, messages):
        self.prompts.append(messages)
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        # With the raw answer asked for, LangChain returns a parsing error instead of raising it.
        unreadable = isinstance(answer, OutputParserException)
        if isinstance(answer, Exception) and not (unreadable and self.include_raw):
            raise answer
        if not self.include_raw:
            return answer
        return {
            "raw": AIMessage("", response_metadata=self.ending),
            "parsed": None if unreadable else answer,
            "parsing_error": answer if unreadable else None,
        }
