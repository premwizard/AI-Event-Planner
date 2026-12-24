"""Stands in for the embedding model: no download, and the same answer every time."""

import hashlib
import math

from app.ai.embedding import EmbeddingUnavailable
from app.ai.search_words import FILLERS
from app.models.passage import EMBEDDING_SIZE

# Words that mean the same, also in Hindi. All others are strangers to each other.
MEANINGS = [
    {"deposit", "advance", "prepayment", "जमा", "अग्रिम"},
    {"cancel", "cancellation", "refund", "रद्द"},
    {"flowers", "marigold", "decoration", "फूल"},
]


def _place(word: str) -> int:
    for number, words in enumerate(MEANINGS):
        if word in words:
            return number
    digest = int(hashlib.sha256(word.encode()).hexdigest(), 16)
    return len(MEANINGS) + digest % (EMBEDDING_SIZE - len(MEANINGS))


class FakeEmbedder:
    def __init__(self, model_name="fake", available=True, before=None):
        self.model_name = model_name
        self.available = available
        # Awaited while the "model" works, to see what else happens at that moment.
        self.before = before
        self.embedded: list[str] = []

    def count_tokens(self, text: str) -> int:
        if not self.available:
            raise EmbeddingUnavailable
        return len(text.split())

    async def passages(self, texts) -> list[list[float]]:
        if not self.available:
            raise EmbeddingUnavailable
        if self.before:
            await self.before()
        self.embedded += texts
        return [self._vector(text) for text in texts]

    async def question(self, text: str) -> list[float]:
        return (await self.passages([text]))[0]

    def _vector(self, text: str) -> list[float]:
        vector = [0.0] * EMBEDDING_SIZE
        words = {word.strip(".,?!:।") for word in text.lower().split()}
        for word in words - FILLERS - {""}:
            vector[_place(word)] = 1.0
        length = math.sqrt(sum(vector)) or 1.0
        return [value / length for value in vector]
