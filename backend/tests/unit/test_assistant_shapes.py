"""What the search and the assistant accept before anything is looked up."""

import uuid
from pathlib import Path

import pytest
from pydantic import TypeAdapter, ValidationError

from app.core.settings import Settings
from app.schemas.assistant import ApprovalIn, MessageContent, QuestionIn, QuoteContent, TaskContent
from app.schemas.search import SearchText

TASK = {"title": "Call the florist", "due_date": "2027-03-01"}
MESSAGE = {"recipient": "Meera", "body": "Hello\n\nThe hall is booked."}
QUOTE = {
    "quote_id": str(uuid.uuid4()),
    "vendor_name": "Saffron Table",
    "total": "4500.50",
    "currency": "INR",
    "paid_twice": ["food"],
}


@pytest.mark.parametrize(
    "content,shape", [(TASK, TaskContent), (MESSAGE, MessageContent), (QUOTE, QuoteContent)]
)
def test_each_content_is_read_as_its_own_kind_and_comes_back_the_same(content, shape):
    approval = ApprovalIn.model_validate({"content": content})
    assert type(approval.content) is shape
    assert approval.content.model_dump(mode="json") == content


@pytest.mark.parametrize(
    "content",
    [
        TASK | {"workspace_id": str(uuid.uuid4())},
        {"title": "No day given"},
        TASK | {"title": " "},
        MESSAGE | {"body": " \x00 "},
        MESSAGE | {"body": "x" * 4001},
        QUOTE | {"total": "1e999"},
    ],
)
def test_other_content_is_refused(content):
    with pytest.raises(ValidationError):
        ApprovalIn.model_validate({"content": content})


@pytest.mark.parametrize("question", ["", " \x00\n ", "x" * 1001])
def test_a_question_needs_words_and_has_a_limit(question):
    with pytest.raises(ValidationError):
        QuestionIn(question=question, request_id=uuid.uuid4())


def test_a_question_keeps_its_lines_but_nothing_postgres_cannot_store():
    question = QuestionIn(question=" Who\x00pays?\nWhen? ", request_id=uuid.uuid4()).question
    assert question == "Who pays?\nWhen?"


def test_search_text_is_2_to_300_characters_after_cleaning():
    search_text = TypeAdapter(SearchText)
    assert search_text.validate_python(" ab ") == "ab"
    for refused in ("a", " a ", "x" * 301):
        with pytest.raises(ValidationError):
            search_text.validate_python(refused)


def test_settings_of_search_and_assistant(valid_env):
    settings = Settings(_env_file=None)
    assert settings.embedding_model == ""
    assert settings.embedding_folder == Path.home() / ".event-planner" / "models"
    assert (settings.questions_per_hour, settings.answers_at_once) == (30, 20)
    assert settings.answer_timeout_seconds == 120
    with pytest.raises(ValidationError, match="embedding_folder"):
        Settings(_env_file=None, embedding_folder="models")
