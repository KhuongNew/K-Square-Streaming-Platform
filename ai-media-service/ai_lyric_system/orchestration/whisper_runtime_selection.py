from __future__ import annotations

from dataclasses import dataclass, field

from ai_lyric_system.alignment.external_lyrics_alignment import (
    ExternalLyricsAlignmentRequest,
    ExternalLyricsAlignmentService,
)
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline
from ai_lyric_system.orchestration.whisper_input_selection import (
    RECOMMEND_USE_DEMUCS_VOCALS,
    RECOMMEND_USE_RAW,
    WhisperCandidateProfileMetrics,
    WhisperInputSelectionDecision,
    WhisperInputSelectionPolicy,
)


LONG_GAP_SECONDS = 2.5


@dataclass(frozen=True)
class WhisperTimelineCandidate:
    input_source: str
    profile_name: str
    timeline: WhisperWordTimeline | None = None
    warnings: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class WhisperRuntimeSelectionResult:
    selected_input_source: str
    selected_profile: str | None
    recommendation: str
    confidence: str
    reason: str
    selected_timeline: WhisperWordTimeline | None
    warnings: list[str]
    metrics: list[WhisperCandidateProfileMetrics]


class WhisperRuntimeSelectionService:
    def __init__(
        self,
        *,
        policy: WhisperInputSelectionPolicy | None = None,
        alignment_service: ExternalLyricsAlignmentService | None = None,
    ) -> None:
        self.policy = policy or WhisperInputSelectionPolicy()
        self.alignment_service = alignment_service or ExternalLyricsAlignmentService()

    def select(
        self,
        candidates: list[WhisperTimelineCandidate],
        *,
        lyrics_text: str | None,
    ) -> WhisperRuntimeSelectionResult:
        metrics = [
            self._candidate_metrics(candidate, lyrics_text=lyrics_text)
            for candidate in candidates
        ]
        decision = self.policy.select(metrics, used_alignment=bool(lyrics_text))
        selected_timeline = self._selected_timeline(candidates, decision)
        warnings = _collect_warnings(candidates)
        if selected_timeline is None:
            warnings.append(f"Whisper runtime selection did not select a timeline: {decision.reason}")
        return WhisperRuntimeSelectionResult(
            selected_input_source=decision.selected_input_source,
            selected_profile=decision.selected_profile,
            recommendation=decision.recommendation,
            confidence=decision.confidence,
            reason=decision.reason,
            selected_timeline=selected_timeline,
            warnings=warnings,
            metrics=metrics,
        )

    def _candidate_metrics(
        self,
        candidate: WhisperTimelineCandidate,
        *,
        lyrics_text: str | None,
    ) -> WhisperCandidateProfileMetrics:
        timeline = candidate.timeline
        if timeline is None:
            return WhisperCandidateProfileMetrics(
                candidate_name=candidate.input_source,
                profile_name=candidate.profile_name,
                available=False,
                invalid_timing_warning_count=_count_invalid_timing_warnings(candidate.warnings),
                low_confidence=True,
            )

        warnings = [*candidate.warnings, *timeline.warnings]
        alignment_score = None
        low_confidence = not timeline.has_word_timestamps or timeline.word_count == 0
        if lyrics_text:
            alignment = self.alignment_service.align(
                ExternalLyricsAlignmentRequest(
                    lyrics_text=lyrics_text,
                    whisper_timeline=timeline,
                    requested_outputs=[],
                    audio_duration=timeline.end,
                )
            )
            alignment_score = alignment.metrics.alignment_score
            low_confidence = alignment.low_confidence
            warnings.extend(alignment.warnings)

        return WhisperCandidateProfileMetrics(
            candidate_name=candidate.input_source,
            profile_name=candidate.profile_name,
            available=True,
            has_word_timestamps=timeline.has_word_timestamps,
            word_count=timeline.word_count,
            invalid_timing_warning_count=_count_invalid_timing_warnings(warnings),
            long_gap_count=count_long_gaps(timeline),
            repeated_token_ratio=repeated_token_ratio(timeline),
            heuristic_score=score_timeline(timeline, warnings),
            alignment_score=alignment_score,
            low_confidence=low_confidence,
        )

    def _selected_timeline(
        self,
        candidates: list[WhisperTimelineCandidate],
        decision: WhisperInputSelectionDecision,
    ) -> WhisperWordTimeline | None:
        if decision.recommendation not in {RECOMMEND_USE_RAW, RECOMMEND_USE_DEMUCS_VOCALS}:
            return None
        for candidate in candidates:
            if (
                candidate.input_source == decision.selected_input_source
                and candidate.profile_name == decision.selected_profile
            ):
                return candidate.timeline
        return None


def score_timeline(timeline: WhisperWordTimeline, warnings: list[str]) -> float:
    if timeline.word_count == 0:
        return 0.0
    score = 0.35
    if timeline.has_word_timestamps:
        score += 0.25
    score += min(0.20, timeline.word_count / 1000)
    score -= min(0.15, count_long_gaps(timeline) * 0.03)
    score -= min(0.15, repeated_token_ratio(timeline) * 0.3)
    score -= min(0.15, _count_invalid_timing_warnings(warnings) * 0.02)
    return round(max(0.0, min(1.0, score)), 4)


def count_long_gaps(timeline: WhisperWordTimeline) -> int:
    return sum(
        1
        for left, right in zip(timeline.words, timeline.words[1:])
        if right.start - left.end >= LONG_GAP_SECONDS
    )


def repeated_token_ratio(timeline: WhisperWordTimeline) -> float:
    if timeline.word_count < 2:
        return 0.0
    repeated = sum(
        1
        for left, right in zip(timeline.words, timeline.words[1:])
        if left.word_normalized and left.word_normalized == right.word_normalized
    )
    return round(repeated / max(1, timeline.word_count - 1), 4)


def _count_invalid_timing_warnings(warnings: list[str]) -> int:
    return sum(1 for warning in warnings if "invalid timing" in warning)


def _collect_warnings(candidates: list[WhisperTimelineCandidate]) -> list[str]:
    warnings: list[str] = []
    for candidate in candidates:
        warnings.extend(candidate.warnings)
        if candidate.timeline is not None:
            warnings.extend(candidate.timeline.warnings)
    return warnings
