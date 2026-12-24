import time

import pytest

from app.ai.citations import CitedText


def read(*pieces: str) -> tuple[list[str], CitedText]:
    text = CitedText()
    shown = [text.add(piece) for piece in pieces]
    return [*shown, text.finish()], text


@pytest.mark.parametrize(
    "pieces,text,cited",
    [
        (["Due on 1 March [1]."], "Due on 1 March.", {1}),
        (["Due on 1 March [", "1", "]."], "Due on 1 March.", {1}),
        (["Half [1][2], rest later [3, 12]."], "Half, rest later.", {1, 2, 3, 12}),
        (["Half ", "[1", ",", " 2] now"], "Half now", {1, 2}),
        (["In [2027] and [a] and ["], "In [2027] and [a] and [", set()),
        (["One\n\nTwo [1]\nThree"], "One\n\nTwo\nThree", {1}),
        (["जमा राशि [1]।"], "जमा राशि।", {1}),
        ([""], "", set()),
        # A number of the event, not of a passage.
        (["For [150] guests"], "For [150] guests", set()),
        (["Half [1;2] and more 【3】."], "Half and more.", {1, 2, 3}),
        (["Half 【", "3】."], "Half.", {3}),
    ],
)
def test_marks_become_numbers(pieces, text, cited):
    shown, result = read(*pieces)
    assert ("".join(shown), result.text, result.cited) == (text, text, cited)


def test_every_way_to_split_a_text_gives_the_same():
    text = "Half [1] is due, the rest [2, 3]. See [2027]."
    for size in range(1, len(text)):
        pieces = [text[start : start + size] for start in range(0, len(text), size)]
        shown, result = read(*pieces)
        assert "".join(shown) == "Half is due, the rest. See [2027]."
        assert result.cited == {1, 2, 3}


def test_text_is_shown_at_once_and_only_a_possible_mark_waits():
    shown, _ = read("Half is", " due", " [1")
    assert shown == ["Half is", " due", "", " [1"]


def test_an_open_bracket_does_not_hold_text_for_ever():
    shown, _ = read("[" + "1" * 40)
    assert shown[0]


@pytest.mark.parametrize("size", [1, 4, 40_000])
def test_a_long_run_of_spaces_takes_no_time(size):
    spaces = " " * 40_000
    started = time.perf_counter()
    shown, _ = read("Half", *[spaces[i : i + size] for i in range(0, len(spaces), size)], "[1].")
    assert time.perf_counter() - started < 1
    assert "".join(shown).strip(" .") == "Half"
