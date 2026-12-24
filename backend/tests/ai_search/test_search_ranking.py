from uuid import UUID

import pytest

from app.ai.search_ranking import Hit, merge_results

A, B, C, D = (UUID(int=number) for number in range(1, 5))


def merge(vector=(), keyword=(), limit=10, **options):
    return merge_results(
        [Hit(*hit) for hit in vector],
        [Hit(*hit) for hit in keyword],
        min_similarity=0.4,
        min_coverage=0.5,
        limit=limit,
        **options,
    )


def ids(*args, **options):
    return [ranked.id for ranked in merge(*args, **options)]


def test_a_passage_found_both_ways_comes_first():
    assert ids([(A, 0.9), (B, 0.8)], [(B, 1.0), (C, 0.5)]) == [B, A, C]


def test_each_hit_must_pass_the_minimum_of_its_own_search():
    # 0.45 is enough for a similarity and too little for a share of words.
    assert ids([(A, 0.45), (B, 0.39)], [(C, 0.45), (D, 0.5)]) == [A, D]


def test_a_weak_hit_does_not_help_a_passage_found_the_other_way():
    (ranked,) = merge([(A, 0.1)], [(A, 1.0)])
    assert ranked.score == pytest.approx(1 / 61)


def test_nothing_relevant_gives_an_empty_list():
    assert merge([(A, 0.32), (B, 0.2)], [(A, 0.25)]) == []
    assert merge() == []


def test_equal_scores_share_a_rank_and_ties_end_by_id():
    ranked = merge([(C, 0.8), (A, 0.8), (B, 0.7)], rank_constant=0)
    assert [(r.id, r.score) for r in ranked] == [(A, 1), (C, 1), (B, pytest.approx(1 / 3))]


def test_the_order_of_the_hits_does_not_matter():
    hits = [(A, 0.5), (B, 0.9), (C, 0.5), (D, 0.7)]
    assert merge(hits) == merge(reversed(hits))


def test_a_score_that_is_no_number_is_dropped():
    assert ids([(A, float("nan")), (B, 0.5)], [(C, float("nan"))]) == [B]


def test_a_duplicate_counts_once_with_its_best_score():
    ranked = merge([(A, 0.5), (B, 0.6), (A, 0.9)], rank_constant=0)
    assert [(r.id, r.score) for r in ranked] == [(A, 1), (B, 0.5)]


@pytest.mark.parametrize(("limit", "expected"), [(0, []), (1, [A]), (5, [A, B])])
def test_the_limit_applies_after_merging(limit, expected):
    assert ids([(A, 0.9), (B, 0.8)], limit=limit) == expected
