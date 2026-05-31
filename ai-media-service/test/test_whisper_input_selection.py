from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.orchestration.whisper_input_selection import (  # noqa: E402
    CONFIDENCE_HIGH,
    CONFIDENCE_LOW,
    CONFIDENCE_MEDIUM,
    INPUT_SOURCE_DEMUCS_VOCALS,
    INPUT_SOURCE_NONE,
    INPUT_SOURCE_RAW,
    RECOMMEND_INCONCLUSIVE,
    RECOMMEND_UNAVAILABLE,
    RECOMMEND_USE_DEMUCS_VOCALS,
    RECOMMEND_USE_RAW,
    WhisperCandidateProfileMetrics,
    WhisperInputSelectionPolicy,
)


def metrics(
    candidate_name: str,
    profile_name: str = "lyrics_vad_off",
    *,
    available: bool = True,
    has_word_timestamps: bool = True,
    word_count: int = 100,
    invalid_timing_warning_count: int = 0,
    long_gap_count: int = 0,
    repeated_token_ratio: float = 0.0,
    heuristic_score: float = 0.7,
    alignment_score: float | None = None,
    low_confidence: bool = False,
) -> WhisperCandidateProfileMetrics:
    return WhisperCandidateProfileMetrics(
        candidate_name=candidate_name,
        profile_name=profile_name,
        available=available,
        has_word_timestamps=has_word_timestamps,
        word_count=word_count,
        invalid_timing_warning_count=invalid_timing_warning_count,
        long_gap_count=long_gap_count,
        repeated_token_ratio=repeated_token_ratio,
        heuristic_score=heuristic_score,
        alignment_score=alignment_score,
        low_confidence=low_confidence,
    )


def test_alignment_score_chooses_best_candidate_profile() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [
            metrics(INPUT_SOURCE_RAW, alignment_score=0.92),
            metrics(INPUT_SOURCE_DEMUCS_VOCALS, "lyrics_vad_soft", alignment_score=0.61),
        ],
        used_alignment=True,
    )

    assert decision.selected_input_source == INPUT_SOURCE_RAW
    assert decision.selected_profile == "lyrics_vad_off"
    assert decision.recommendation == RECOMMEND_USE_RAW
    assert decision.confidence == CONFIDENCE_HIGH
    assert decision.reason == "better alignment score"


def test_close_alignment_scores_are_inconclusive() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [
            metrics(INPUT_SOURCE_RAW, alignment_score=0.82),
            metrics(INPUT_SOURCE_DEMUCS_VOCALS, alignment_score=0.78),
        ],
        used_alignment=True,
    )

    assert decision.selected_input_source == INPUT_SOURCE_NONE
    assert decision.recommendation == RECOMMEND_INCONCLUSIVE
    assert decision.reason == "close scores"


def test_heuristic_chooses_better_candidate_without_lyrics() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [
            metrics(INPUT_SOURCE_RAW, heuristic_score=0.42),
            metrics(INPUT_SOURCE_DEMUCS_VOCALS, "lyrics_context", heuristic_score=0.78),
        ],
        used_alignment=False,
    )

    assert decision.selected_input_source == INPUT_SOURCE_DEMUCS_VOCALS
    assert decision.selected_profile == "lyrics_context"
    assert decision.recommendation == RECOMMEND_USE_DEMUCS_VOCALS
    assert decision.confidence == CONFIDENCE_MEDIUM
    assert decision.reason == "better heuristic score"


def test_word_count_alone_does_not_create_high_confidence() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [
            metrics(INPUT_SOURCE_RAW, word_count=2000, heuristic_score=0.90),
            metrics(INPUT_SOURCE_DEMUCS_VOCALS, word_count=5, heuristic_score=0.50),
        ],
        used_alignment=False,
    )

    assert decision.recommendation == RECOMMEND_USE_RAW
    assert decision.confidence == CONFIDENCE_MEDIUM


def test_missing_word_timestamps_are_penalized() -> None:
    policy = WhisperInputSelectionPolicy()
    with_words = metrics(INPUT_SOURCE_RAW, has_word_timestamps=True, heuristic_score=0.70)
    without_words = metrics(INPUT_SOURCE_RAW, has_word_timestamps=False, heuristic_score=0.70)

    assert policy.score(without_words, used_alignment=False) < policy.score(
        with_words,
        used_alignment=False,
    )


def test_low_confidence_candidate_cannot_be_high_confidence() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [
            metrics(INPUT_SOURCE_RAW, alignment_score=0.95, low_confidence=True),
            metrics(INPUT_SOURCE_DEMUCS_VOCALS, alignment_score=0.60),
        ],
        used_alignment=True,
    )

    assert decision.recommendation == RECOMMEND_USE_RAW
    assert decision.confidence == CONFIDENCE_LOW


def test_raw_only_returns_use_raw_with_caveat() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [metrics(INPUT_SOURCE_RAW, alignment_score=0.75)],
        used_alignment=True,
    )

    assert decision.selected_input_source == INPUT_SOURCE_RAW
    assert decision.recommendation == RECOMMEND_USE_RAW
    assert decision.confidence == CONFIDENCE_MEDIUM
    assert decision.reason == "no comparison candidate"


def test_no_available_candidates_returns_unavailable() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [
            metrics(INPUT_SOURCE_RAW, available=False),
            metrics(INPUT_SOURCE_DEMUCS_VOCALS, available=False),
        ],
        used_alignment=False,
    )

    assert decision.selected_input_source == INPUT_SOURCE_NONE
    assert decision.selected_profile is None
    assert decision.recommendation == RECOMMEND_UNAVAILABLE
    assert decision.confidence == CONFIDENCE_LOW
    assert decision.reason == "no available candidates"


def test_unavailable_candidate_is_not_selected_when_other_available() -> None:
    decision = WhisperInputSelectionPolicy().select(
        [
            metrics(INPUT_SOURCE_RAW, available=False, heuristic_score=1.0),
            metrics(INPUT_SOURCE_DEMUCS_VOCALS, heuristic_score=0.4),
        ],
        used_alignment=False,
    )

    assert decision.selected_input_source == INPUT_SOURCE_DEMUCS_VOCALS
    assert decision.recommendation == RECOMMEND_USE_DEMUCS_VOCALS
