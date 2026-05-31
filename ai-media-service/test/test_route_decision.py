from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.lyrics.confidence import LyricsConfidenceScorer  # noqa: E402
from ai_lyric_system.lyrics.providers import LyricsCandidate  # noqa: E402
from ai_lyric_system.lyrics.route_decision import (  # noqa: E402
    RouteType,
    decide_initial_route,
    decide_post_alignment_route,
)


def candidate(**overrides: object) -> LyricsCandidate:
    values = {
        "provider_name": "lrclib",
        "source_id": "1",
        "title": "Song",
        "artist": "Artist",
        "duration_seconds": 200.0,
        "synced_lyrics": "[00:01.00]Line",
        "plain_lyrics": "Line",
    }
    values.update(overrides)
    return LyricsCandidate(**values)


def score(item: LyricsCandidate):
    return LyricsConfidenceScorer().score(
        item,
        query_title="Song",
        query_artist="Artist",
        upload_duration_seconds=200.0,
    )


def test_cache_hit_returns_cache_route() -> None:
    decision = decide_initial_route(cache_hit=True, scored_candidates=[])

    assert decision.route == RouteType.CACHE_HIT


def test_high_confidence_synced_candidate_returns_direct_lrc() -> None:
    decision = decide_initial_route(cache_hit=False, scored_candidates=[score(candidate())])

    assert decision.route == RouteType.DIRECT_LRC
    assert decision.candidate is not None


def test_plain_external_lyrics_return_alignment_route() -> None:
    decision = decide_initial_route(
        cache_hit=False,
        scored_candidates=[score(candidate(synced_lyrics=None, plain_lyrics="Line"))],
    )

    assert decision.route == RouteType.ALIGN_EXTERNAL_LYRICS


def test_lower_confidence_synced_candidate_returns_alignment_route() -> None:
    decision = decide_initial_route(
        cache_hit=False,
        scored_candidates=[score(candidate(duration_seconds=260.0))],
    )

    assert decision.route == RouteType.ALIGN_EXTERNAL_LYRICS


def test_no_candidate_returns_ai_only() -> None:
    decision = decide_initial_route(cache_hit=False, scored_candidates=[])

    assert decision.route == RouteType.AI_ONLY


def test_low_alignment_score_converts_to_low_confidence() -> None:
    decision = decide_post_alignment_route(
        current_route=RouteType.ALIGN_EXTERNAL_LYRICS,
        alignment_score=0.2,
        candidate=candidate(),
        confidence_score=0.8,
    )

    assert decision.route == RouteType.LOW_CONFIDENCE


def test_acceptable_alignment_keeps_current_route() -> None:
    decision = decide_post_alignment_route(
        current_route=RouteType.ALIGN_EXTERNAL_LYRICS,
        alignment_score=0.8,
        candidate=candidate(),
        confidence_score=0.8,
    )

    assert decision.route == RouteType.ALIGN_EXTERNAL_LYRICS
