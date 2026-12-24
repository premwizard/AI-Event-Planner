"""Puts the hits of the vector search and the keyword search into one order."""

import math
from collections.abc import Iterable
from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class Hit:
    """Score: the similarity in a vector search, the share of words found in a keyword search."""

    id: UUID
    score: float


@dataclass(frozen=True)
class Ranked:
    """Score: only good for ordering. It says nothing about how relevant the passage is."""

    id: UUID
    score: float


def _ranks(hits: Iterable[Hit], minimum: float) -> dict[UUID, int]:
    """The place of each good enough hit, from 1. Equal scores share a place: 1, 1, 3."""
    best: dict[UUID, float] = {}
    for hit in hits:
        # NaN is what a vector of zeros gives. It has no place in any order.
        if math.isfinite(hit.score) and hit.score >= minimum:
            best[hit.id] = max(hit.score, best.get(hit.id, hit.score))
    ranks: dict[UUID, int] = {}
    rank, previous = 0, None
    for place, (id_, score) in enumerate(sorted(best.items(), key=lambda pair: -pair[1]), 1):
        if score != previous:
            rank, previous = place, score
        ranks[id_] = rank
    return ranks


def merge_results(
    vector_hits: Iterable[Hit],
    keyword_hits: Iterable[Hit],
    *,
    min_similarity: float,
    min_coverage: float,
    limit: int,
    rank_constant: int = 60,
) -> list[Ranked]:
    """Reciprocal rank fusion. An empty list means that nothing relevant was found.

    The minimums must be applied here, before merging. A merged score is made of places only, and
    the best of a bad list is in first place just like the best of a good one, so no limit on
    merged scores could tell "nothing found" from a good answer.
    """
    scores: dict[UUID, float] = {}
    for ranks in (_ranks(vector_hits, min_similarity), _ranks(keyword_hits, min_coverage)):
        for id_, rank in ranks.items():
            scores[id_] = scores.get(id_, 0.0) + 1 / (rank_constant + rank)
    ordered = sorted(scores.items(), key=lambda pair: (-pair[1], pair[0]))
    return [Ranked(id_, score) for id_, score in ordered[: max(limit, 0)]]
