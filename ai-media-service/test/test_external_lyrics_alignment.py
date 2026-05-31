from __future__ import annotations

import json
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.external_lyrics_alignment import (  # noqa: E402
    ExternalLyricsAlignmentRequest,
    ExternalLyricsAlignmentService,
)
from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord  # noqa: E402
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402


def timeline(
    words: list[tuple[str, float, float]],
    *,
    has_word_timestamps: bool = True,
) -> WhisperWordTimeline:
    return WhisperWordTimeline(
        words=[
            NormalizedWhisperWord(
                index=index,
                word_original=word,
                word_normalized=word.casefold(),
                start=start,
                end=end,
                probability=0.9 if has_word_timestamps else None,
            )
            for index, (word, start, end) in enumerate(words)
        ],
        has_word_timestamps=has_word_timestamps,
    )


def align(
    lyrics: str | list[str],
    words: list[tuple[str, float, float]],
    *,
    has_word_timestamps: bool = True,
):
    kwargs = {"lyrics_lines": lyrics} if isinstance(lyrics, list) else {"lyrics_text": lyrics}
    return ExternalLyricsAlignmentService().align(
        ExternalLyricsAlignmentRequest(
            whisper_timeline=timeline(words, has_word_timestamps=has_word_timestamps),
            requested_outputs=["srt", "vtt", "lrc", "json"],
            audio_duration=8.0,
            **kwargs,
        )
    )


def test_exact_lyrics_and_word_timeline_produce_good_alignment() -> None:
    result = align(
        "hello world\nsing again",
        [
            ("hello", 0.0, 0.3),
            ("world", 0.3, 0.8),
            ("sing", 1.5, 1.8),
            ("again", 1.8, 2.2),
        ],
    )

    assert result.low_confidence is False
    assert result.metrics.alignment_score >= 0.9
    assert [line.text for line in result.lines] == ["hello world", "sing again"]
    assert result.outputs["srt"].startswith("1\n00:00:00,000 -->")
    assert "WEBVTT" in result.outputs["vtt"]
    assert "[00:00.00]hello world" in result.outputs["lrc"]
    assert json.loads(result.outputs["json"])[0]["text"] == "hello world"


def test_partial_mismatch_produces_lower_score_than_exact_alignment() -> None:
    exact = align(
        "hello world",
        [("hello", 0.0, 0.3), ("world", 0.3, 0.8)],
    )
    partial = align(
        "hello bright world",
        [("hello", 0.0, 0.3), ("world", 0.6, 1.0)],
    )

    assert partial.metrics.alignment_score < exact.metrics.alignment_score
    assert partial.lines[0].match_method == "sequence_match"


def test_repeated_lyric_lines_remain_monotonic() -> None:
    result = align(
        ["la la", "la la"],
        [
            ("la", 0.0, 0.2),
            ("la", 0.2, 0.4),
            ("la", 1.0, 1.2),
            ("la", 1.2, 1.4),
        ],
    )

    assert [line.text for line in result.lines] == ["la la", "la la"]
    assert result.lines[0].end <= result.lines[1].start
    assert result.metrics.overlap_count == 0


def test_unmatched_line_is_interpolated_and_monotonic() -> None:
    result = align(
        "first line\nmissing lyric\nlast line",
        [
            ("first", 0.0, 0.3),
            ("line", 0.3, 0.6),
            ("last", 3.0, 3.3),
            ("line", 3.3, 3.6),
        ],
    )

    assert result.metrics.unmatched_line_count == 1
    assert result.metrics.interpolated_line_count == 1
    assert result.lines[0].end <= result.lines[1].start
    assert result.lines[1].end <= result.lines[2].start
    assert result.lines[1].match_method == "interpolated"


def test_timeline_without_real_word_timestamps_is_low_confidence_with_warning() -> None:
    result = align(
        "hello world",
        [("hello", 0.0, 0.4), ("world", 0.4, 0.8)],
        has_word_timestamps=False,
    )

    assert result.low_confidence is True
    assert (
        "real word timestamps are required for high-confidence external lyrics alignment"
        in result.warnings
    )


def test_formatted_outputs_do_not_contain_blank_cues() -> None:
    result = align(
        "\nhello world\n\nsing again\n",
        [
            ("hello", 0.0, 0.3),
            ("world", 0.3, 0.8),
            ("sing", 1.5, 1.8),
            ("again", 1.8, 2.2),
        ],
    )

    assert "\n\n\n" not in result.outputs["srt"]
    assert "\n\n\n" not in result.outputs["vtt"]
    assert "" not in [item["text"] for item in json.loads(result.outputs["json"])]
    assert "[]" not in result.outputs["lrc"]


def test_low_confidence_case_is_marked_clearly() -> None:
    result = align(
        "alpha beta\ngamma delta\nepsilon zeta",
        [("unrelated", 0.0, 0.5), ("words", 0.5, 1.0)],
    )

    assert result.low_confidence is True
    assert result.metrics.low_confidence is True
    assert "external lyrics alignment confidence is low" in result.warnings
