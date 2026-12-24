"""The search evaluation itself is checked here, with a stand-in for the embedding model."""

import uuid

import pytest
from sqlalchemy import func, select

from app.models.document import Document
from app.services import search
from app.services.search import FoundPassage
from evals.assistant.documents import DOCUMENTS, LAWN
from evals.assistant.report import Answer, Counts, count, print_report
from evals.assistant.run import MINIMUMS, WORDS_ALONE, measure
from evals.assistant.samples import ANSWERED, PLANTED, UNANSWERED, Place, Question
from tests.ai.fake_embedder import FakeEmbedder


@pytest.mark.parametrize("question", [*ANSWERED, PLANTED], ids=lambda question: question.text)
def test_every_answer_stands_on_its_page(question):
    assert question.places
    for place in question.places:
        assert place.words in DOCUMENTS[place.filename][place.page - 1]


def passage(page: int, text: str) -> FoundPassage:
    return FoundPassage(uuid.uuid4(), uuid.uuid4(), LAWN, page, None, text)


def test_what_is_counted():
    question = Question("English", "How many cars?", (Place(LAWN, 2, "150 cars"),))
    right, near, wrong = passage(2, "takes 150 cars"), passage(2, "a horse"), passage(1, "150 cars")
    found = {
        (right, wrong): Counts(first=1, page=1, passage=1, false=0),
        (wrong, right): Counts(first=0, page=1, passage=1, false=0),
        (near,): Counts(first=1, page=1, passage=0, false=0),
        (wrong,): Counts(first=0, page=0, passage=0, false=0),
        (): Counts(first=0, page=0, passage=0, false=0),
    }
    for passages, counts in found.items():
        assert count([Answer(question, {0.3: list(passages)}, [])], 0.3) == counts
    nowhere = Question("English", "Is there a cake?")
    assert count([Answer(nowhere, {0.3: [wrong]}, [])], 0.3).false == 1
    assert count([Answer(nowhere, {0.3: []}, [])], 0.3).false == 0


async def test_it_searches_with_every_minimum(session_factory, session, capsys):
    before = search.MIN_SIMILARITY
    answers = await measure(session_factory, FakeEmbedder())
    assert search.MIN_SIMILARITY == before
    assert len(answers) == len(ANSWERED) + len(UNANSWERED)
    assert await session.scalar(select(func.count(Document.id))) == len(DOCUMENTS)
    # A higher minimum never lets more questions without an answer through.
    false = [count(answers, minimum).false for minimum in MINIMUMS]
    assert false == sorted(false, reverse=True)
    assert 0 < count(answers, WORDS_ALONE).page < len(ANSWERED)
    print_report(answers, before, MINIMUMS)
    assert f"at the minimum in use ({before:.2f})" in capsys.readouterr().out
