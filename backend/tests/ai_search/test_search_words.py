import pytest

from app.ai.search_words import search_words


@pytest.mark.parametrize(
    ("question", "words"),
    [
        ("What is the deposit for the main hall?", ["deposit", "main", "hall"]),
        ("क्या अग्रिम राशि वापस होगी?", ["अग्रिम", "राशि", "वापस"]),
        ("Deposit kitna hai aur kab dena hoga?", ["deposit", "dena"]),
        ("Is it due in May?", ["due", "may"]),
        ("What is it?", []),
        ("", []),
        ("?! ...", []),
    ],
)
def test_filler_words_are_left_out(question, words):
    assert search_words(question) == words


def test_hindi_words_keep_their_marks():
    assert search_words("रद्द करने की शर्तें") == ["रद्द", "करने", "शर्तें"]


def test_wide_letters_and_capitals_are_made_plain():
    assert search_words("ＨＡＬＬ Hall ﬁne") == ["hall", "fine"]


def test_numbers_stay_whole():
    question = "Rs. 1,45,000 or 6.50, on 2026-12-24."
    assert search_words(question) == ["rs", "1,45,000", "6.50", "2026-12-24"]


def test_at_most_twelve_different_words_in_the_order_asked():
    question = " ".join(f"word{n} word{n}" for n in range(20))
    assert search_words(question) == [f"word{n}" for n in range(12)]
