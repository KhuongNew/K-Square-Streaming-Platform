from __future__ import annotations

import re
from dataclasses import dataclass, field, replace

from ai_lyric_system.subtitles.models import SubtitleLine


DEFAULT_HALLUCINATION_PHRASES = (
    "thanks for watching",
    "thank you for watching",
    "don't forget to subscribe",
    "like and subscribe",
    "subscribe to my channel",
)


@dataclass(frozen=True)
class WhisperQualityFilterConfig:
    min_confidence_for_trailing_cue: float = 0.10
    min_confidence_absolute: float = 0.05
    long_gap_seconds: float = 25.0
    hallucination_phrases: tuple[str, ...] = DEFAULT_HALLUCINATION_PHRASES
    enable_trailing_gap_filter: bool = True


@dataclass(frozen=True)
class WhisperQualityFilterResult:
    lines: list[SubtitleLine]
    removed_count: int
    warnings: list[str] = field(default_factory=list)
    low_confidence: bool = False


class WhisperQualityFilterService:
    def __init__(self, config: WhisperQualityFilterConfig | None = None) -> None:
        self.config = config or WhisperQualityFilterConfig()
        self._normalized_phrases = tuple(
            _normalize_text(phrase) for phrase in self.config.hallucination_phrases
        )

    def filter_lines(self, lines: list[SubtitleLine]) -> WhisperQualityFilterResult:
        if not lines:
            return WhisperQualityFilterResult(lines=[], removed_count=0)

        kept: list[SubtitleLine] = []
        warnings: list[str] = []
        removed_count = 0

        for index, line in enumerate(lines):
            reason = self._removal_reason(line, lines, index)
            if reason is not None:
                removed_count += 1
                warnings.append(f"removed suspicious whisper cue: {reason}")
                continue
            kept.append(line)

        reindexed = [
            replace(line, index=index)
            for index, line in enumerate(kept, start=1)
        ]
        if removed_count and not reindexed:
            warnings.append("all whisper cues were removed by quality filtering")

        return WhisperQualityFilterResult(
            lines=reindexed,
            removed_count=removed_count,
            warnings=warnings,
            low_confidence=removed_count > 0,
        )

    def _removal_reason(
        self,
        line: SubtitleLine,
        all_lines: list[SubtitleLine],
        index: int,
    ) -> str | None:
        normalized_text = _normalize_text(line.text)
        if not normalized_text:
            return "blank text"

        if self._matches_hallucination_phrase(normalized_text):
            return "hallucination phrase"

        if self._is_trailing_low_confidence_after_long_gap(line, all_lines, index):
            return "low-confidence trailing cue after long gap"

        if self._is_extremely_low_confidence_suspicious(line, normalized_text):
            return "extremely low-confidence suspicious cue"

        return None

    def _matches_hallucination_phrase(self, normalized_text: str) -> bool:
        return any(phrase in normalized_text for phrase in self._normalized_phrases)

    def _is_trailing_low_confidence_after_long_gap(
        self,
        line: SubtitleLine,
        all_lines: list[SubtitleLine],
        index: int,
    ) -> bool:
        if not self.config.enable_trailing_gap_filter:
            return False
        if index != len(all_lines) - 1 or index == 0:
            return False
        confidence = line.confidence
        if confidence is None or confidence >= self.config.min_confidence_for_trailing_cue:
            return False
        previous = all_lines[index - 1]
        gap = line.start - previous.end
        if gap < self.config.long_gap_seconds:
            return False
        return _looks_phrase_like(line.text)

    def _is_extremely_low_confidence_suspicious(
        self,
        line: SubtitleLine,
        normalized_text: str,
    ) -> bool:
        confidence = line.confidence
        if confidence is None or confidence >= self.config.min_confidence_absolute:
            return False
        return _looks_phrase_like(line.text) and _has_non_lyric_signal(normalized_text)


def _normalize_text(text: str) -> str:
    normalized = text.casefold().replace("'", "")
    normalized = re.sub(r"[^a-z0-9]+", " ", normalized)
    return " ".join(normalized.split())


def _looks_phrase_like(text: str) -> bool:
    word_count = len(text.split())
    return 2 <= word_count <= 12


def _has_non_lyric_signal(normalized_text: str) -> bool:
    signals = ("watching", "subscribe", "channel", "video")
    return any(signal in normalized_text for signal in signals)
