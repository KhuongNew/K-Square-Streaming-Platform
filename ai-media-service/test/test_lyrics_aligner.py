from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.lyrics_aligner import LyricsAligner  # noqa: E402
from ai_lyric_system.alignment.lyrics_normalizer import LyricsNormalizer  # noqa: E402
from ai_lyric_system.alignment.whisper_normalizer import WhisperNormalizer  # noqa: E402


def normalize_lyrics(lines: list[str]):
    return LyricsNormalizer().normalize_lines(lines)


def normalize_words(words: list[tuple[str, float, float]]):
    return WhisperNormalizer().normalize_segments(
        [
            {
                "words": [
                    {"word": word, "start": start, "end": end, "probability": 0.9}
                    for word, start, end in words
                ]
            }
        ]
    )


def test_exact_match_maps_lines_to_word_timestamps() -> None:
    result = LyricsAligner().align(
        normalize_lyrics(["hello world", "sing again"]),
        normalize_words(
            [
                ("hello", 0.0, 0.3),
                ("world", 0.3, 0.8),
                ("sing", 1.5, 1.8),
                ("again", 1.8, 2.2),
            ]
        ),
    )

    assert [(line.start, line.end, line.text) for line in result.lines] == [
        (0.0, 0.8, "hello world"),
        (1.5, 2.2, "sing again"),
    ]
    assert result.metrics.matched_line_ratio == 1.0
    assert result.metrics.low_confidence is False


def test_partial_match_aligns_with_lower_confidence() -> None:
    result = LyricsAligner().align(
        normalize_lyrics(["hello bright world"]),
        normalize_words([("hello", 0.0, 0.3), ("world", 0.6, 1.0)]),
    )

    assert result.lines[0].match_method == "sequence_match"
    assert 0.58 <= (result.lines[0].confidence or 0.0) < 1.0


def test_unmatched_middle_line_is_interpolated() -> None:
    result = LyricsAligner().align(
        normalize_lyrics(["first line", "missing lyric", "last line"]),
        normalize_words(
            [
                ("first", 0.0, 0.3),
                ("line", 0.3, 0.6),
                ("last", 3.0, 3.3),
                ("line", 3.3, 3.6),
            ]
        ),
        audio_duration=5.0,
    )

    assert result.lines[1].match_method == "interpolated"
    assert result.lines[0].end <= result.lines[1].start
    assert result.lines[1].end <= result.lines[2].start
    assert result.metrics.unmatched_line_count == 1
    assert result.metrics.interpolated_line_count == 1


def test_duplicate_repeated_lyrics_align_monotonically() -> None:
    result = LyricsAligner().align(
        normalize_lyrics(["la la", "la la"]),
        normalize_words(
            [
                ("la", 0.0, 0.2),
                ("la", 0.2, 0.4),
                ("la", 1.0, 1.2),
                ("la", 1.2, 1.4),
            ]
        ),
    )

    assert result.lines[0].start == 0.0
    assert result.lines[1].start == 1.0
    assert result.lines[1].start >= result.lines[0].end
    assert result.metrics.overlap_count == 0


def test_mostly_unmatched_lyrics_produce_low_confidence() -> None:
    result = LyricsAligner().align(
        normalize_lyrics(["alpha beta", "gamma delta", "epsilon zeta"]),
        normalize_words([("unrelated", 0.0, 0.5), ("words", 0.5, 1.0)]),
        audio_duration=6.0,
    )

    assert result.metrics.low_confidence is True
    assert result.metrics.alignment_score < 0.55
    assert result.metrics.unmatched_line_count >= 2


def test_metrics_include_expected_fields() -> None:
    result = LyricsAligner().align(
        normalize_lyrics(["hello world"]),
        normalize_words([("hello", 0.0, 0.3), ("world", 0.3, 0.8)]),
    )

    assert result.metrics.matched_word_ratio == 1.0
    assert result.metrics.matched_line_ratio == 1.0
    assert result.metrics.unmatched_line_count == 0
    assert result.metrics.interpolated_line_count == 0
    assert result.metrics.average_chars_per_second > 0
    assert result.metrics.overlap_count == 0
