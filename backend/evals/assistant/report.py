"""Counts and prints what the search found."""

from collections.abc import Sequence
from dataclasses import dataclass

from app.services.search import FoundPassage
from evals.assistant.samples import Question


@dataclass(frozen=True)
class Scored:
    similarity: float
    passage: FoundPassage


@dataclass(frozen=True)
class Answer:
    question: Question
    # What the search returned, by the minimum similarity it was run with.
    found: dict[float, list[FoundPassage]]
    # The most similar passages whatever the minimum, best first.
    scored: list[Scored]


def on_right_page(question: Question, passage: FoundPassage) -> bool:
    return any((passage.filename, passage.page) == (p.filename, p.page) for p in question.places)


def has_answer(question: Question, passage: FoundPassage) -> bool:
    """Stricter than the page, which can hold several passages."""
    return any(
        (passage.filename, passage.page) == (place.filename, place.page)
        and place.words in passage.text
        for place in question.places
    )


@dataclass(frozen=True)
class Counts:
    first: int
    page: int
    passage: int
    false: int


def count(answers: Sequence[Answer], minimum: float) -> Counts:
    first = page = passage = false = 0
    for answer in answers:
        question, found = answer.question, answer.found[minimum]
        if not question.places:
            false += bool(found)
            continue
        right = [on_right_page(question, each) for each in found]
        first += right[:1] == [True]
        page += any(right)
        passage += any(has_answer(question, each) for each in found)
    return Counts(first, page, passage, false)


def _place(passage: FoundPassage) -> str:
    return f"{passage.filename} p. {passage.page}"


def _score(answer: Answer) -> str:
    """How similar the passage with the answer is, and its place among all."""
    for number, each in enumerate(answer.scored, 1):
        if has_answer(answer.question, each.passage):
            return f"{each.similarity:.2f} at {number}"
    return "not near"


def _verdict(answer: Answer, found: list[FoundPassage]) -> str:
    if not any(on_right_page(answer.question, each) for each in found):
        return "missed"
    if not on_right_page(answer.question, found[0]):
        return "later"
    return "first"


def print_report(answers: Sequence[Answer], minimum: float, minimums: Sequence[float]) -> None:
    answered = [answer for answer in answers if answer.question.places]
    unanswered = [answer for answer in answers if not answer.question.places]

    print(f"Questions with an answer, at the minimum in use ({minimum:.2f})")
    print("right page: first, later or missed | similarity of the answer | the question\n")
    for answer in answered:
        found = answer.found[minimum]
        verdict = _verdict(answer, found)
        print(f"{verdict:7} {_score(answer):11} {answer.question.text}")
        if verdict != "first":
            wanted = " or ".join(f"{p.filename} p. {p.page}" for p in answer.question.places)
            print(f"        wanted {wanted}; first was {_place(found[0]) if found else 'nothing'}")

    print("\nQuestions the documents do not answer: best similarity, and what was returned\n")
    for answer in unanswered:
        found = answer.found[minimum]
        best = answer.scored[0].similarity if answer.scored else 0
        returned = f"{len(found)}, first {_place(found[0])}" if found else "nothing"
        print(f"{best:.2f}  {answer.question.text}  ->  {returned}")

    print("\nRight page found, by language")
    for language in dict.fromkeys(answer.question.language for answer in answered):
        those = [answer for answer in answered if answer.question.language == language]
        print(f"  {language}: {count(those, minimum).page} of {len(those)}")

    print(f"\n{len(answered)} questions with an answer, {len(unanswered)} without\n")
    print("minimum      page first  page found  answer found  false")
    for each in minimums:
        counts = count(answers, each)
        name = "words alone" if each > 1 else f"{each:.2f}"
        print(
            f"{name:11}  {counts.first:10}  {counts.page:10}  {counts.passage:12}  {counts.false:5}"
        )
