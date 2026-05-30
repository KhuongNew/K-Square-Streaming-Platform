from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher

from ai_lyric_system.lyrics.providers import LyricsCandidate


@dataclass(frozen=True)
class LyricsConfidenceScore:
    candidate: LyricsCandidate
    duration_score: float
    title_score: float
    artist_score: float
    lyrics_source_score: float
    final_confidence: float
    duration_delta: float | None


class LyricsConfidenceScorer:
    def score(
        self,
        candidate: LyricsCandidate,
        *,
        query_title: str,
        query_artist: str | None = None,
        upload_duration_seconds: float | None = None,
    ) -> LyricsConfidenceScore:
        duration_delta, duration_score = self._duration_score(
            upload_duration_seconds,
            candidate.duration_seconds,
        )
        title_score = self._text_similarity(query_title, candidate.title)
        artist_score = self._artist_score(query_artist, candidate.artist)
        lyrics_source_score = self._lyrics_source_score(candidate)
        final_confidence = (
            duration_score * 0.35
            + title_score * 0.30
            + artist_score * 0.15
            + lyrics_source_score * 0.20
        )

        if candidate.confidence_hint is not None:
            final_confidence = (final_confidence + candidate.confidence_hint) / 2

        return LyricsConfidenceScore(
            candidate=candidate,
            duration_score=duration_score,
            title_score=title_score,
            artist_score=artist_score,
            lyrics_source_score=lyrics_source_score,
            final_confidence=round(max(0.0, min(1.0, final_confidence)), 4),
            duration_delta=duration_delta,
        )

    def _duration_score(
        self,
        upload_duration_seconds: float | None,
        provider_duration_seconds: float | None,
    ) -> tuple[float | None, float]:
        if upload_duration_seconds is None or provider_duration_seconds is None:
            return None, 0.70

        delta = abs(upload_duration_seconds - provider_duration_seconds)
        if delta <= 1:
            return delta, 1.0
        if delta <= 2:
            return delta, 0.90
        if delta <= 5:
            return delta, 0.60
        if delta <= 15:
            return delta, 0.35
        return delta, 0.10

    def _artist_score(self, query_artist: str | None, candidate_artist: str | None) -> float:
        if not query_artist or not candidate_artist:
            return 0.75
        return self._text_similarity(query_artist, candidate_artist)

    def _lyrics_source_score(self, candidate: LyricsCandidate) -> float:
        if candidate.has_synced_lyrics:
            return 1.0
        if candidate.has_plain_lyrics:
            return 0.65
        return 0.0

    def _text_similarity(self, left: str | None, right: str | None) -> float:
        left_key = self._normalize_text(left)
        right_key = self._normalize_text(right)
        if not left_key or not right_key:
            return 0.0
        return SequenceMatcher(None, left_key, right_key).ratio()

    def _normalize_text(self, value: str | None) -> str:
        if not value:
            return ""
        normalized = "".join(char.casefold() if char.isalnum() else " " for char in value)
        return " ".join(normalized.split())
