from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from ai_lyric_system.audio.audio_probe import AudioProbeResult, probe_audio
from ai_lyric_system.database.hasher import generate_audio_sha256
from ai_lyric_system.lyrics.confidence import LyricsConfidenceScore, LyricsConfidenceScorer
from ai_lyric_system.lyrics.lrclib_provider import LRCLibProvider
from ai_lyric_system.lyrics.providers import LyricsCandidate, LyricsProvider
from ai_lyric_system.lyrics.route_decision import (
    RouteDecision,
    RouteType,
    decide_initial_route,
)
from ai_lyric_system.subtitles.formatter import (
    post_process_lines,
    to_json,
    to_lrc,
    to_srt,
    to_vtt,
)
from ai_lyric_system.subtitles.lrc_parser import parse_lrc


SUPPORTED_OUTPUTS = {"srt", "vtt", "lrc", "json"}


class EmptyLyricsProvider:
    provider_name = "empty"

    def search(
        self,
        title: str,
        artist: str | None = None,
        duration_seconds: float | None = None,
    ) -> list[LyricsCandidate]:
        return []

    def get_candidate(self, candidate_id: str) -> LyricsCandidate | None:
        return None


@dataclass(frozen=True)
class LyricsPlanRequest:
    audio_path: Path
    title: str | None = None
    artist: str | None = None
    requested_outputs: list[str] | None = None
    profile: str = "quality"
    cache_hit: bool = False
    query_source: str = "explicit"
    query_confidence: float = 1.0


@dataclass(frozen=True)
class LyricsCandidateReport:
    provider_name: str
    source_id: str
    title: str
    artist: str | None
    duration_seconds: float | None
    has_synced_lyrics: bool
    has_plain_lyrics: bool
    confidence_score: float | None = None
    duration_delta: float | None = None


@dataclass(frozen=True)
class LyricsPlanResult:
    audio_sha256: str
    duration_seconds: float | None
    candidates: list[LyricsCandidateReport]
    confidence_report: list[LyricsConfidenceScore]
    selected_route: RouteType
    selected_candidate: LyricsCandidateReport | None
    outputs: dict[str, str]
    warnings: list[str]
    selected_lyrics_text: str | None = None
    low_confidence: bool = False
    alignment_warnings: list[str] | None = None
    selected_input_source: str | None = None
    selected_profile: str | None = None
    selection_confidence: str | None = None
    selection_reason: str | None = None


class LyricsPlanningService:
    def __init__(
        self,
        *,
        audio_probe_func: Callable[[Path], AudioProbeResult] = probe_audio,
        provider: LyricsProvider | None = None,
        confidence_scorer: LyricsConfidenceScorer | None = None,
    ) -> None:
        self.audio_probe_func = audio_probe_func
        self.provider = provider if provider is not None else LRCLibProvider()
        self.confidence_scorer = confidence_scorer or LyricsConfidenceScorer()

    def plan(self, request: LyricsPlanRequest) -> LyricsPlanResult:
        warnings: list[str] = []
        audio_sha256 = generate_audio_sha256(request.audio_path)
        probe_result = self.audio_probe_func(request.audio_path)
        requested_outputs = self._normalize_requested_outputs(request.requested_outputs)

        if request.cache_hit:
            return LyricsPlanResult(
                audio_sha256=audio_sha256,
                duration_seconds=probe_result.duration_seconds,
                candidates=[],
                confidence_report=[],
                selected_route=RouteType.CACHE_HIT,
                selected_candidate=None,
                outputs={},
                warnings=warnings,
            )

        candidates = self._search_candidates(request, probe_result, warnings)
        confidence_report = [
            self._apply_query_confidence(
                self.confidence_scorer.score(
                    candidate,
                    query_title=request.title or request.audio_path.stem,
                    query_artist=request.artist,
                    upload_duration_seconds=probe_result.duration_seconds,
                ),
                request.query_confidence,
            )
            for candidate in candidates
        ]
        route = decide_initial_route(cache_hit=False, scored_candidates=confidence_report)
        selected_candidate = self._candidate_report_from_route(route, confidence_report)
        outputs = self._build_direct_lrc_outputs(route, requested_outputs, warnings)
        selected_lyrics_text = self._selected_external_lyrics_text(route)

        return LyricsPlanResult(
            audio_sha256=audio_sha256,
            duration_seconds=probe_result.duration_seconds,
            candidates=[
                self._candidate_report(score.candidate, score)
                for score in confidence_report
            ],
            confidence_report=confidence_report,
            selected_route=route.route,
            selected_candidate=selected_candidate,
            outputs=outputs,
            warnings=warnings,
            selected_lyrics_text=selected_lyrics_text,
        )

    def _search_candidates(
        self,
        request: LyricsPlanRequest,
        probe_result: AudioProbeResult,
        warnings: list[str],
    ) -> list[LyricsCandidate]:
        title = request.title or request.audio_path.stem
        try:
            candidates = self.provider.search(
                title,
                artist=request.artist,
                duration_seconds=probe_result.duration_seconds,
            )
            last_error = getattr(self.provider, "last_error", None)
            if last_error:
                warnings.append(f"lyrics provider warning: {last_error}")
            return candidates
        except Exception as exc:
            warnings.append(f"lyrics provider failed: {exc}")
            return []

    def _build_direct_lrc_outputs(
        self,
        route: RouteDecision,
        requested_outputs: set[str],
        warnings: list[str],
    ) -> dict[str, str]:
        if route.route != RouteType.DIRECT_LRC or route.candidate is None:
            return {}

        synced_lyrics = route.candidate.synced_lyrics or ""
        try:
            lines = parse_lrc(synced_lyrics)
            lines = post_process_lines(lines)
            if not lines:
                warnings.append("direct LRC candidate did not produce subtitle lines")
                return {}
        except Exception as exc:
            warnings.append(f"direct LRC formatting failed: {exc}")
            return {}

        output_builders = {
            "srt": to_srt,
            "vtt": to_vtt,
            "lrc": to_lrc,
            "json": to_json,
        }
        return {
            output_name: output_builders[output_name](lines)
            for output_name in sorted(requested_outputs)
        }

    def _candidate_report_from_route(
        self,
        route: RouteDecision,
        confidence_report: list[LyricsConfidenceScore],
    ) -> LyricsCandidateReport | None:
        if route.candidate is None:
            return None

        for score in confidence_report:
            if score.candidate == route.candidate:
                return self._candidate_report(route.candidate, score)
        return self._candidate_report(route.candidate, None)

    def _selected_external_lyrics_text(self, route: RouteDecision) -> str | None:
        if route.route != RouteType.ALIGN_EXTERNAL_LYRICS or route.candidate is None:
            return None
        if route.candidate.plain_lyrics and route.candidate.plain_lyrics.strip():
            return route.candidate.plain_lyrics
        if route.candidate.synced_lyrics and route.candidate.synced_lyrics.strip():
            parsed = parse_lrc(route.candidate.synced_lyrics)
            lines = [line.text.strip() for line in parsed if line.text and line.text.strip()]
            if lines:
                return "\n".join(lines)
        return None

    def _candidate_report(
        self,
        candidate: LyricsCandidate,
        score: LyricsConfidenceScore | None,
    ) -> LyricsCandidateReport:
        return LyricsCandidateReport(
            provider_name=candidate.provider_name,
            source_id=candidate.source_id,
            title=candidate.title,
            artist=candidate.artist,
            duration_seconds=candidate.duration_seconds,
            has_synced_lyrics=candidate.has_synced_lyrics,
            has_plain_lyrics=candidate.has_plain_lyrics,
            confidence_score=score.final_confidence if score is not None else None,
            duration_delta=score.duration_delta if score is not None else None,
        )

    def _normalize_requested_outputs(self, requested_outputs: list[str] | None) -> set[str]:
        if not requested_outputs:
            return {"srt", "vtt", "lrc", "json"}
        normalized = {item.lower() for item in requested_outputs}
        return normalized & SUPPORTED_OUTPUTS

    def _apply_query_confidence(
        self,
        score: LyricsConfidenceScore,
        query_confidence: float,
    ) -> LyricsConfidenceScore:
        if query_confidence >= 1.0:
            return score
        adjusted_confidence = round(score.final_confidence * max(0.0, query_confidence), 4)
        return LyricsConfidenceScore(
            candidate=score.candidate,
            duration_score=score.duration_score,
            title_score=score.title_score,
            artist_score=score.artist_score,
            lyrics_source_score=score.lyrics_source_score,
            final_confidence=adjusted_confidence,
            duration_delta=score.duration_delta,
        )
