from __future__ import annotations

from dataclasses import dataclass, field

from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline
from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord
from ai_lyric_system.orchestration.whisper_quality_filter import WhisperQualityFilterService
from ai_lyric_system.subtitles.formatter import (
    DEFAULT_GAP_THRESHOLD,
    DEFAULT_MAX_CHARS_PER_LINE,
    DEFAULT_MAX_WORDS_PER_LINE,
    post_process_lines,
    to_json,
    to_lrc,
    to_srt,
    to_vtt,
)
from ai_lyric_system.subtitles.models import SubtitleLine


SUPPORTED_AI_ONLY_OUTPUTS = {"srt", "vtt", "lrc", "json"}
AI_ONLY_SOURCE = "whisper"
AI_ONLY_MATCH_METHOD = "ai_only_word_timestamps"
AI_ONLY_COARSE_MATCH_METHOD = "ai_only_coarse_segment_timestamps"


@dataclass(frozen=True)
class AIOnlyTranscriptionRequest:
    whisper_timeline: WhisperWordTimeline
    requested_outputs: list[str] | None = None
    audio_duration: float | None = None


@dataclass(frozen=True)
class AIOnlyTranscriptionResult:
    lines: list[SubtitleLine]
    outputs: dict[str, str]
    low_confidence: bool
    warnings: list[str] = field(default_factory=list)


class AIOnlyTranscriptionService:
    def __init__(
        self,
        *,
        max_chars: int = DEFAULT_MAX_CHARS_PER_LINE,
        max_words: int = DEFAULT_MAX_WORDS_PER_LINE,
        gap_threshold: float = 0.75,
        quality_filter: WhisperQualityFilterService | None = None,
    ) -> None:
        self.max_chars = max_chars
        self.max_words = max_words
        self.gap_threshold = max(gap_threshold, DEFAULT_GAP_THRESHOLD)
        self.quality_filter = quality_filter or WhisperQualityFilterService()

    def build_outputs(self, request: AIOnlyTranscriptionRequest) -> AIOnlyTranscriptionResult:
        warnings = list(request.whisper_timeline.warnings)
        low_confidence = False

        if not request.whisper_timeline.has_word_timestamps:
            low_confidence = True
            warnings.append(
                "AI_ONLY output used coarse segment timestamps; real word timestamps are unavailable"
            )

        raw_lines = self._build_lines(request.whisper_timeline)
        if not raw_lines:
            warnings.append("AI_ONLY timeline did not produce usable subtitle lines")
            return AIOnlyTranscriptionResult(
                lines=[],
                outputs={},
                low_confidence=True,
                warnings=warnings,
            )

        lines = post_process_lines(
            raw_lines,
            max_chars=self.max_chars,
            max_words=self.max_words,
            gap_threshold=self.gap_threshold,
            audio_duration=request.audio_duration,
        )
        if not lines:
            warnings.append("AI_ONLY post-processing removed all subtitle lines")
            return AIOnlyTranscriptionResult(
                lines=[],
                outputs={},
                low_confidence=True,
                warnings=warnings,
            )

        filter_result = self.quality_filter.filter_lines(lines)
        warnings.extend(filter_result.warnings)
        if filter_result.low_confidence:
            low_confidence = True
        if not filter_result.lines:
            warnings.append("AI_ONLY quality filtering removed all subtitle lines")
            return AIOnlyTranscriptionResult(
                lines=[],
                outputs={},
                low_confidence=True,
                warnings=warnings,
            )

        lines = post_process_lines(
            filter_result.lines,
            max_chars=self.max_chars,
            max_words=self.max_words,
            gap_threshold=self.gap_threshold,
            audio_duration=request.audio_duration,
        )
        if not lines:
            warnings.append("AI_ONLY post-filter post-processing removed all subtitle lines")
            return AIOnlyTranscriptionResult(
                lines=[],
                outputs={},
                low_confidence=True,
                warnings=warnings,
            )

        outputs = _format_outputs(lines, _normalize_requested_outputs(request.requested_outputs))
        if not outputs:
            warnings.append("AI_ONLY requested outputs did not include supported formats")

        return AIOnlyTranscriptionResult(
            lines=lines,
            outputs=outputs,
            low_confidence=low_confidence,
            warnings=warnings,
        )

    def _build_lines(self, timeline: WhisperWordTimeline) -> list[SubtitleLine]:
        valid_words = [
            word
            for word in timeline.words
            if word.word_original.strip() and word.end > word.start >= 0
        ]
        if not valid_words:
            return []

        match_method = (
            AI_ONLY_MATCH_METHOD
            if timeline.has_word_timestamps
            else AI_ONLY_COARSE_MATCH_METHOD
        )
        lines: list[SubtitleLine] = []
        current: list[NormalizedWhisperWord] = []

        for word in valid_words:
            if current and self._should_flush(current, word):
                lines.append(_words_to_line(current, index=len(lines) + 1, match_method=match_method))
                current = []
            current.append(word)

        if current:
            lines.append(_words_to_line(current, index=len(lines) + 1, match_method=match_method))
        return lines

    def _should_flush(
        self,
        current: list[NormalizedWhisperWord],
        next_word: NormalizedWhisperWord,
    ) -> bool:
        last_word = current[-1]
        gap = max(0.0, next_word.start - last_word.end)
        if gap > self.gap_threshold:
            return True

        combined_text = " ".join([word.word_original.strip() for word in current] + [next_word.word_original.strip()])
        if len(combined_text) > self.max_chars:
            return True
        if len(current) + 1 > self.max_words:
            return True
        if _ends_sentence(last_word.word_original) and len(current) >= 4:
            return True
        return False


def _words_to_line(
    words: list[NormalizedWhisperWord],
    *,
    index: int,
    match_method: str,
) -> SubtitleLine:
    confidence_values = [word.probability for word in words if word.probability is not None]
    confidence = min(confidence_values) if confidence_values else None
    return SubtitleLine(
        index=index,
        start=words[0].start,
        end=words[-1].end,
        text=" ".join(word.word_original.strip() for word in words if word.word_original.strip()),
        source=AI_ONLY_SOURCE,
        confidence=confidence,
        match_method=match_method,
    )


def _normalize_requested_outputs(requested_outputs: list[str] | None) -> set[str]:
    if not requested_outputs:
        return set(SUPPORTED_AI_ONLY_OUTPUTS)
    return {item.strip().lower() for item in requested_outputs if item.strip()} & SUPPORTED_AI_ONLY_OUTPUTS


def _format_outputs(lines: list[SubtitleLine], requested_outputs: set[str]) -> dict[str, str]:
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


def _ends_sentence(text: str) -> bool:
    return text.rstrip().endswith((".", "!", "?", ";", ":"))
