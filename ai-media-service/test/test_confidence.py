from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.lyrics.confidence import LyricsConfidenceScorer  # noqa: E402
from ai_lyric_system.lyrics.providers import LyricsCandidate  # noqa: E402


def make_candidate(**overrides: object) -> LyricsCandidate:
    values = {
        "provider_name": "lrclib",
        "source_id": "1",
        "title": "My Song",
        "artist": "The Artist",
        "duration_seconds": 180.0,
        "synced_lyrics": "[00:01.00]Hello",
        "plain_lyrics": "Hello",
    }
    values.update(overrides)
    return LyricsCandidate(**values)


def test_exact_synced_match_scores_high() -> None:
    score = LyricsConfidenceScorer().score(
        make_candidate(),
        query_title="My Song",
        query_artist="The Artist",
        upload_duration_seconds=180.5,
    )

    assert score.final_confidence >= 0.95
    assert score.duration_delta == 0.5
    assert score.lyrics_source_score == 1.0


def test_duration_mismatch_lowers_confidence() -> None:
    scorer = LyricsConfidenceScorer()
    good = scorer.score(
        make_candidate(duration_seconds=180.0),
        query_title="My Song",
        query_artist="The Artist",
        upload_duration_seconds=180.0,
    )
    bad = scorer.score(
        make_candidate(duration_seconds=220.0),
        query_title="My Song",
        query_artist="The Artist",
        upload_duration_seconds=180.0,
    )

    assert bad.duration_score < good.duration_score
    assert bad.final_confidence < good.final_confidence


def test_missing_artist_does_not_zero_score() -> None:
    score = LyricsConfidenceScorer().score(
        make_candidate(artist=None),
        query_title="My Song",
        query_artist="The Artist",
        upload_duration_seconds=180.0,
    )

    assert score.artist_score == 0.75
    assert score.final_confidence > 0.80


def test_plain_lyrics_score_lower_than_synced_lyrics() -> None:
    scorer = LyricsConfidenceScorer()
    synced = scorer.score(
        make_candidate(synced_lyrics="[00:01.00]Hello", plain_lyrics="Hello"),
        query_title="My Song",
        query_artist="The Artist",
        upload_duration_seconds=180.0,
    )
    plain = scorer.score(
        make_candidate(synced_lyrics=None, plain_lyrics="Hello"),
        query_title="My Song",
        query_artist="The Artist",
        upload_duration_seconds=180.0,
    )

    assert plain.lyrics_source_score < synced.lyrics_source_score
    assert plain.final_confidence < synced.final_confidence
