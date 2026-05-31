from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.orchestration.whisper_quality_filter import (  # noqa: E402
    WhisperQualityFilterConfig,
    WhisperQualityFilterService,
)
from ai_lyric_system.subtitles.models import SubtitleLine  # noqa: E402


def line(
    index: int,
    start: float,
    end: float,
    text: str,
    *,
    confidence: float | None = 0.9,
) -> SubtitleLine:
    return SubtitleLine(
        index=index,
        start=start,
        end=end,
        text=text,
        source="whisper",
        confidence=confidence,
        match_method="ai_only_word_timestamps",
    )


def test_removes_trailing_thanks_for_watching_after_long_gap() -> None:
    service = WhisperQualityFilterService()
    lines = [
        line(1, 0.0, 2.0, "real lyric line"),
        line(2, 40.0, 42.0, "Thanks for watching. Thank you very much.", confidence=0.0019),
    ]

    result = service.filter_lines(lines)

    assert [item.text for item in result.lines] == ["real lyric line"]
    assert result.removed_count == 1
    assert result.low_confidence is True
    assert "hallucination phrase" in " ".join(result.warnings)


def test_removes_common_subscribe_phrase() -> None:
    result = WhisperQualityFilterService().filter_lines(
        [
            line(1, 0.0, 1.0, "keep singing"),
            line(2, 1.0, 2.0, "Don't forget to subscribe!", confidence=0.8),
        ]
    )

    assert [item.text for item in result.lines] == ["keep singing"]
    assert result.removed_count == 1


def test_does_not_remove_normal_lyric_with_acceptable_confidence() -> None:
    lines = [line(1, 0.0, 1.0, "thank you for loving me", confidence=0.8)]

    result = WhisperQualityFilterService().filter_lines(lines)

    assert result.lines == lines
    assert result.removed_count == 0
    assert result.low_confidence is False


def test_low_confidence_alone_does_not_remove_normal_lyric() -> None:
    lines = [line(1, 0.0, 1.0, "and I will stay", confidence=0.01)]

    result = WhisperQualityFilterService().filter_lines(lines)

    assert [item.text for item in result.lines] == ["and I will stay"]
    assert result.removed_count == 0


def test_trailing_low_confidence_after_long_gap_removes_suspicious_video_phrase() -> None:
    config = WhisperQualityFilterConfig(long_gap_seconds=20.0)
    result = WhisperQualityFilterService(config).filter_lines(
        [
            line(1, 0.0, 2.0, "actual lyric"),
            line(2, 40.0, 42.0, "video ends now", confidence=0.04),
        ]
    )

    assert [item.text for item in result.lines] == ["actual lyric"]
    assert result.removed_count == 1
    assert "trailing cue" in " ".join(result.warnings)


def test_all_removed_case_returns_empty_lines_and_warning() -> None:
    result = WhisperQualityFilterService().filter_lines(
        [line(1, 0.0, 1.0, "Like and subscribe", confidence=0.5)]
    )

    assert result.lines == []
    assert result.removed_count == 1
    assert result.low_confidence is True
    assert "all whisper cues were removed" in " ".join(result.warnings)


def test_reindexes_kept_lines_and_preserves_timestamps() -> None:
    result = WhisperQualityFilterService().filter_lines(
        [
            line(1, 0.0, 1.0, "first lyric"),
            line(2, 1.2, 1.8, "Subscribe to my channel", confidence=0.8),
            line(3, 2.0, 3.0, "second lyric"),
        ]
    )

    assert [(item.index, item.start, item.end, item.text) for item in result.lines] == [
        (1, 0.0, 1.0, "first lyric"),
        (2, 2.0, 3.0, "second lyric"),
    ]


def test_input_lines_are_not_mutated() -> None:
    lines = [
        line(10, 0.0, 1.0, "first lyric"),
        line(11, 1.0, 2.0, "Thanks for watching"),
    ]

    WhisperQualityFilterService().filter_lines(lines)

    assert lines[0].index == 10
    assert lines[1].index == 11
