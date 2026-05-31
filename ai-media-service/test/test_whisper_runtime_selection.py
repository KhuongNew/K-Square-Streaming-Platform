from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord  # noqa: E402
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402
from ai_lyric_system.orchestration.whisper_input_selection import (  # noqa: E402
    RECOMMEND_INCONCLUSIVE,
    RECOMMEND_UNAVAILABLE,
    RECOMMEND_USE_DEMUCS_VOCALS,
    RECOMMEND_USE_RAW,
)
from ai_lyric_system.orchestration.whisper_runtime_selection import (  # noqa: E402
    WhisperRuntimeSelectionService,
    WhisperTimelineCandidate,
)


def timeline(words: list[tuple[str, float, float]], *, has_word_timestamps: bool = True):
    return WhisperWordTimeline(
        words=[
            NormalizedWhisperWord(
                index=index,
                word_original=word,
                word_normalized=word.casefold(),
                start=start,
                end=end,
                probability=0.9,
            )
            for index, (word, start, end) in enumerate(words)
        ],
        has_word_timestamps=has_word_timestamps,
    )


def test_raw_timeline_only_selects_raw_with_caveat() -> None:
    result = WhisperRuntimeSelectionService().select(
        [
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            )
        ],
        lyrics_text="hello world",
    )

    assert result.recommendation == RECOMMEND_USE_RAW
    assert result.selected_input_source == "raw"
    assert result.selected_profile == "lyrics_vad_off"
    assert result.reason == "no comparison candidate"
    assert result.selected_timeline is not None


def test_raw_and_demucs_selects_better_alignment_score() -> None:
    result = WhisperRuntimeSelectionService().select(
        [
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("noise", 0.0, 0.4), ("words", 0.4, 0.8)]),
            ),
            WhisperTimelineCandidate(
                input_source="demucs_vocals",
                profile_name="lyrics_vad_soft",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
        ],
        lyrics_text="hello world",
    )

    assert result.recommendation == RECOMMEND_USE_DEMUCS_VOCALS
    assert result.selected_input_source == "demucs_vocals"
    assert result.selected_profile == "lyrics_vad_soft"
    assert result.reason == "better alignment score"
    assert result.selected_timeline is not None


def test_close_scores_are_inconclusive_without_selected_timeline() -> None:
    result = WhisperRuntimeSelectionService().select(
        [
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
            WhisperTimelineCandidate(
                input_source="demucs_vocals",
                profile_name="lyrics_vad_soft",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
        ],
        lyrics_text="hello world",
    )

    assert result.recommendation == RECOMMEND_INCONCLUSIVE
    assert result.reason == "close scores"
    assert result.selected_timeline is None


def test_missing_timelines_return_unavailable_without_selected_timeline() -> None:
    result = WhisperRuntimeSelectionService().select(
        [
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=None,
                warnings=["raw unavailable"],
            )
        ],
        lyrics_text="hello world",
    )

    assert result.recommendation == RECOMMEND_UNAVAILABLE
    assert result.selected_timeline is None
    assert "raw unavailable" in result.warnings


def test_low_confidence_selected_timeline_is_still_returned_with_low_confidence_metric() -> None:
    result = WhisperRuntimeSelectionService().select(
        [
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)], has_word_timestamps=False),
            )
        ],
        lyrics_text="hello world",
    )

    assert result.recommendation == RECOMMEND_USE_RAW
    assert result.selected_timeline is not None
    assert result.metrics[0].low_confidence is True
