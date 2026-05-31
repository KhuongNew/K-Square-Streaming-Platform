from __future__ import annotations

from dataclasses import dataclass


INPUT_SOURCE_RAW = "raw"
INPUT_SOURCE_DEMUCS_VOCALS = "demucs_vocals"
INPUT_SOURCE_NONE = "none"

RECOMMEND_USE_RAW = "use_raw"
RECOMMEND_USE_DEMUCS_VOCALS = "use_demucs_vocals"
RECOMMEND_INCONCLUSIVE = "inconclusive_manual_review"
RECOMMEND_UNAVAILABLE = "unavailable"

CONFIDENCE_HIGH = "high"
CONFIDENCE_MEDIUM = "medium"
CONFIDENCE_LOW = "low"

ALIGNMENT_WIN_MARGIN = 0.08
HEURISTIC_WIN_MARGIN = 0.18


@dataclass(frozen=True)
class WhisperCandidateProfileMetrics:
    candidate_name: str
    profile_name: str
    available: bool
    has_word_timestamps: bool = False
    word_count: int = 0
    invalid_timing_warning_count: int = 0
    long_gap_count: int = 0
    repeated_token_ratio: float = 0.0
    heuristic_score: float = 0.0
    alignment_score: float | None = None
    low_confidence: bool = True


@dataclass(frozen=True)
class WhisperInputSelectionDecision:
    selected_input_source: str
    selected_profile: str | None
    recommendation: str
    confidence: str
    reason: str


class WhisperInputSelectionPolicy:
    def select(
        self,
        candidates: list[WhisperCandidateProfileMetrics],
        *,
        used_alignment: bool,
    ) -> WhisperInputSelectionDecision:
        available = [candidate for candidate in candidates if candidate.available]
        if not available:
            return WhisperInputSelectionDecision(
                selected_input_source=INPUT_SOURCE_NONE,
                selected_profile=None,
                recommendation=RECOMMEND_UNAVAILABLE,
                confidence=CONFIDENCE_LOW,
                reason="no available candidates",
            )

        if len(available) == 1:
            candidate = available[0]
            recommendation = _recommendation_for_source(candidate.candidate_name)
            if recommendation is None:
                return self._inconclusive("no comparable supported input source")
            confidence = CONFIDENCE_LOW if candidate.low_confidence else CONFIDENCE_MEDIUM
            return WhisperInputSelectionDecision(
                selected_input_source=candidate.candidate_name,
                selected_profile=candidate.profile_name,
                recommendation=recommendation,
                confidence=confidence,
                reason="no comparison candidate",
            )

        scored = [
            (self.score(candidate, used_alignment=used_alignment), candidate)
            for candidate in available
        ]
        scored.sort(key=lambda item: item[0], reverse=True)
        best_score, best = scored[0]
        second_score, _second = scored[1]
        margin = ALIGNMENT_WIN_MARGIN if _has_alignment_scores(available, used_alignment) else HEURISTIC_WIN_MARGIN
        if best_score - second_score < margin:
            return self._inconclusive("close scores")

        recommendation = _recommendation_for_source(best.candidate_name)
        if recommendation is None:
            return self._inconclusive("best candidate has unsupported input source")

        confidence = self._confidence_for(
            best,
            score_gap=best_score - second_score,
            used_alignment=_has_alignment_scores(available, used_alignment),
        )
        reason = (
            "better alignment score"
            if _has_alignment_scores(available, used_alignment)
            else "better heuristic score"
        )
        return WhisperInputSelectionDecision(
            selected_input_source=best.candidate_name,
            selected_profile=best.profile_name,
            recommendation=recommendation,
            confidence=confidence,
            reason=reason,
        )

    def score(
        self,
        candidate: WhisperCandidateProfileMetrics,
        *,
        used_alignment: bool,
    ) -> float:
        if not candidate.available:
            return 0.0
        if used_alignment and candidate.alignment_score is not None:
            score = candidate.alignment_score
        else:
            score = candidate.heuristic_score

        if not candidate.has_word_timestamps:
            score -= 0.08
        score -= min(0.12, candidate.invalid_timing_warning_count * 0.02)
        score -= min(0.12, candidate.long_gap_count * 0.02)
        score -= min(0.12, candidate.repeated_token_ratio * 0.25)
        if candidate.low_confidence:
            score -= 0.08
        return round(max(0.0, min(1.0, score)), 4)

    def _confidence_for(
        self,
        candidate: WhisperCandidateProfileMetrics,
        *,
        score_gap: float,
        used_alignment: bool,
    ) -> str:
        if candidate.low_confidence:
            return CONFIDENCE_LOW
        if not used_alignment:
            return CONFIDENCE_MEDIUM
        if score_gap >= 0.20 and candidate.alignment_score is not None and candidate.alignment_score >= 0.80:
            return CONFIDENCE_HIGH
        return CONFIDENCE_MEDIUM

    def _inconclusive(self, reason: str) -> WhisperInputSelectionDecision:
        return WhisperInputSelectionDecision(
            selected_input_source=INPUT_SOURCE_NONE,
            selected_profile=None,
            recommendation=RECOMMEND_INCONCLUSIVE,
            confidence=CONFIDENCE_LOW,
            reason=reason,
        )


def _has_alignment_scores(
    candidates: list[WhisperCandidateProfileMetrics],
    used_alignment: bool,
) -> bool:
    return used_alignment and any(candidate.alignment_score is not None for candidate in candidates)


def _recommendation_for_source(source: str) -> str | None:
    if source == INPUT_SOURCE_RAW:
        return RECOMMEND_USE_RAW
    if source == INPUT_SOURCE_DEMUCS_VOCALS:
        return RECOMMEND_USE_DEMUCS_VOCALS
    return None
