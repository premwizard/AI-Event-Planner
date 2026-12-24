"""The words of a question that are worth looking up."""

import re
import unicodedata

MAX_WORDS = 12

# A number keeps its separators ("1,45,000", "6.50", "2026-12-24"). Postgres takes both the
# question's and the passage's apart in the same way.
NUMBER = re.compile(r"\d+(?:[.,:/-]\d+)*")

# Words that are in nearly every question and passage. "may" (the month) and "main" (hall) are not
# listed, as they also name something at an event.
ENGLISH = """
a about am an and any are as at be been but by can could did do does for from had has have how i
if in into is it its many me much my of on or our please s shall should so tell than that the
their them then there these they this those to us was we were what when where which who whom
whose why will with would you your
"""
HINDI = """
का की के को से में पर है हैं था थी थे हो होगा होगी होंगे और या भी ही तो कि यह ये वह वे इस उस इन उन
क्या कब कहाँ कहां कौन कितना कितनी कितने कैसे क्यों लिए ने मुझे हम हमें हमारा हमारी हमारे मेरा मेरी मेरे
आप कर करना करें बताओ बताइए एक
"""
LATIN_HINDI = """
ka ki ke ko se mein par hai hain tha thi ho hoga hogi honge aur ya bhi hi toh yeh ye woh wo kya
kab kahan kaun kitna kitni kitne kaise kyun kyu liye ne mujhe hum hamein hamara hamari hamare
mera meri mere aap kar karna karein batao bataiye
"""


def _normal(text: str) -> str:
    return unicodedata.normalize("NFKC", text).lower()


FILLERS = frozenset(_normal(ENGLISH + HINDI + LATIN_HINDI).split())


def _belongs_to_word(character: str) -> bool:
    """Python's \\w leaves out vowel signs, which would break Hindi words into pieces."""
    return (
        character.isalnum()
        or unicodedata.category(character).startswith("M")
        or character in "\u200c\u200d"
    )


def _split(text: str) -> list[str]:
    """Letters and digits; everything else separates words, except inside a number."""
    words = []
    position = 0
    while position < len(text):
        if not _belongs_to_word(text[position]):
            position += 1
            continue
        number = NUMBER.match(text, position)
        end = number.end() if number else position + 1
        while end < len(text) and _belongs_to_word(text[end]):
            end += 1
        words.append(text[position:end])
        position = end
    return words


def search_words(question: str) -> list[str]:
    """Each word once, in the order asked. Empty when the question has only filler words."""
    words = (word for word in _split(_normal(question)) if word not in FILLERS)
    return list(dict.fromkeys(words))[:MAX_WORDS]
