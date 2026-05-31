from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from ai_lyric_system.lyrics.confidence import LyricsConfidenceScore
from ai_lyric_system.lyrics.providers import LyricsCandidate


DIRECT_LRC_CONFIDENCE_THRESHOLD = 0.90
LOW_ALIGNMENT_SCORE_THRESHOLD = 0.55


class RouteType(StrEnum):
    CACHE_HIT = "CACHE_HIT"
    DIRECT_LRC = "DIRECT_LRC"
    ALIGN_EXTERNAL_LYRICS = "ALIGN_EXTERNAL_LYRICS"
    AI_ONLY = "AI_ONLY"
    LOW_CONFIDENCE = "LOW_CONFIDENCE"


@dataclass(frozen=True)
class RouteDecision:
    route: RouteType
    candidate: LyricsCandidate | None = None
    confidence_score: float | None = None
    reason: str = ""


def decide_initial_route(
    *,
    cache_hit: bool,
    scored_candidates: list[LyricsConfidenceScore],
) -> RouteDecision:
    if cache_hit:
        return RouteDecision(route=RouteType.CACHE_HIT, reason="cache hit")

    usable_scores = [score for score in scored_candidates if score.candidate.has_lyrics]
    if not usable_scores:
        return RouteDecision(route=RouteType.AI_ONLY, reason="no external lyrics")

    best_score = max(usable_scores, key=lambda item: item.final_confidence)
    best_candidate = best_score.candidate
    if (
        best_candidate.has_synced_lyrics
        and best_score.final_confidence >= DIRECT_LRC_CONFIDENCE_THRESHOLD
    ):
        return RouteDecision(
            route=RouteType.DIRECT_LRC,
            candidate=best_candidate,
            confidence_score=best_score.final_confidence,
            reason="high confidence synced lyrics",
        )

    return RouteDecision(
        route=RouteType.ALIGN_EXTERNAL_LYRICS,
        candidate=best_candidate,
        confidence_score=best_score.final_confidence,
        reason="external lyrics need alignment",
    )


def decide_post_alignment_route(
    *,
    current_route: RouteType,
    alignment_score: float | None,
    candidate: LyricsCandidate | None = None,
    confidence_score: float | None = None,
) -> RouteDecision:
    if (
        current_route == RouteType.ALIGN_EXTERNAL_LYRICS
        and alignment_score is not None
        and alignment_score < LOW_ALIGNMENT_SCORE_THRESHOLD
    ):
        return RouteDecision(
            route=RouteType.LOW_CONFIDENCE,
            candidate=candidate,
            confidence_score=confidence_score,
            reason="alignment score below threshold",
        )

    return RouteDecision(
        route=current_route,
        candidate=candidate,
        confidence_score=confidence_score,
        reason="alignment acceptable or not required",
    )
