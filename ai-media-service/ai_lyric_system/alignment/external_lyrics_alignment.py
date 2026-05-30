from __future__ import annotations

from dataclasses import dataclass, field

from ai_lyric_system.alignment.lyrics_aligner import AlignmentMetrics, LyricsAligner
from ai_lyric_system.alignment.lyrics_normalizer import LyricsNormalizer
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline
from ai_lyric_system.subtitles.formatter import (
    post_process_lines,
    to_json,
    to_lrc,
    to_srt,
    to_vtt,
)
from ai_lyric_system.subtitles.models import SubtitleLine


SUPPORTED_ALIGNMENT_OUTPUTS = {"srt", "vtt", "lrc", "json"}


@dataclass(frozen=True)
class ExternalLyricsAlignmentRequest:
    whisper_timeline: WhisperWordTimeline
    lyrics_text: str | None = None
    lyrics_lines: list[str] | None = None
    requested_outputs: list[str] | None = None
    audio_duration: float | None = None


@dataclass(frozen=True)
class ExternalLyricsAlignmentResult:
    lines: list[SubtitleLine]
    metrics: AlignmentMetrics
    low_confidence: bool
    outputs: dict[str, str]
    warnings: list[str] = field(default_factory=list)


class ExternalLyricsAlignmentService:
    def __init__(
        self,
        *,
        lyrics_normalizer: LyricsNormalizer | None = None,
        aligner: LyricsAligner | None = None,
    ) -> None:
        self.lyrics_normalizer = lyrics_normalizer or LyricsNormalizer()
        self.aligner = aligner or LyricsAligner()

    def align(self, request: ExternalLyricsAlignmentRequest) -> ExternalLyricsAlignmentResult:
        warnings = list(request.whisper_timeline.warnings)
        if not request.whisper_timeline.has_word_timestamps:
            warnings.append(
                "real word timestamps are required for high-confidence external lyrics alignment"
            )

        lyric_input = _lyrics_input(request)
        lyric_lines = self.lyrics_normalizer.normalize_lines(lyric_input)
        alignment = self.aligner.align(
            lyric_lines,
            request.whisper_timeline.words,
            audio_duration=request.audio_duration,
        )
        processed_lines = post_process_lines(
            alignment.lines,
            audio_duration=request.audio_duration,
        )
        low_confidence = (
            alignment.metrics.low_confidence
            or not request.whisper_timeline.has_word_timestamps
        )
        outputs = _format_outputs(processed_lines, request.requested_outputs)

        if not lyric_lines:
            warnings.append("no usable external lyric lines were provided")
        if not request.whisper_timeline.words:
            warnings.append("no usable whisper words were provided")
        if alignment.metrics.low_confidence:
            warnings.append("external lyrics alignment confidence is low")

        return ExternalLyricsAlignmentResult(
            lines=processed_lines,
            metrics=alignment.metrics,
            low_confidence=low_confidence,
            outputs=outputs,
            warnings=warnings,
        )


def _lyrics_input(request: ExternalLyricsAlignmentRequest) -> str | list[str]:
    if request.lyrics_lines is not None:
        return [line for line in request.lyrics_lines if str(line).strip()]
    return request.lyrics_text or ""


def _format_outputs(
    lines: list[SubtitleLine],
    requested_outputs: list[str] | None,
) -> dict[str, str]:
    output_names = _normalize_requested_outputs(requested_outputs)
    builders = {
        "srt": to_srt,
        "vtt": to_vtt,
        "lrc": to_lrc,
        "json": to_json,
    }
    return {
        output_name: builders[output_name](lines)
        for output_name in output_names
    }


def _normalize_requested_outputs(requested_outputs: list[str] | None) -> list[str]:
    if not requested_outputs:
        return sorted(SUPPORTED_ALIGNMENT_OUTPUTS)
    return sorted(
        {
            output_name.strip().lower()
            for output_name in requested_outputs
            if output_name.strip().lower() in SUPPORTED_ALIGNMENT_OUTPUTS
        }
    )
