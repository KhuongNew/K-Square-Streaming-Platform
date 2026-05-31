from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
import sys
from typing import Any, Callable


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

SCRIPTS_ROOT = SERVICE_ROOT / "scripts"
if str(SCRIPTS_ROOT) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_ROOT))

from ai_lyric_system.alignment.external_lyrics_alignment import (  # noqa: E402
    ExternalLyricsAlignmentRequest,
    ExternalLyricsAlignmentService,
)
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402
from ai_lyric_system.orchestration.lyrics_runtime_services import TimelineProviderContext  # noqa: E402
from ai_lyric_system.orchestration.whisper_input_selection import (  # noqa: E402
    RECOMMEND_INCONCLUSIVE,
    RECOMMEND_UNAVAILABLE,
    RECOMMEND_USE_DEMUCS_VOCALS,
    RECOMMEND_USE_RAW,
    WhisperCandidateProfileMetrics,
    WhisperInputSelectionDecision,
    WhisperInputSelectionPolicy,
)
from ai_lyric_system.orchestration.whisper_profiles import (  # noqa: E402
    DEFAULT_WHISPER_PROFILE,
    WhisperProfile,
    expand_profile_names,
)
from ai_lyric_system.orchestration.whisper_timeline_provider import (  # noqa: E402
    EngineWhisperTimelineProvider,
)
from manual_whisper_timeline_smoke import build_faster_whisper_engine  # noqa: E402


ALIGNMENT_WIN_MARGIN = 0.08
HEURISTIC_WIN_MARGIN = 0.18
LONG_GAP_SECONDS = 2.5


@dataclass(frozen=True)
class CandidateDiagnostic:
    candidate_name: str
    profile_name: str
    audio_path: Path
    available: bool
    has_word_timestamps: bool = False
    word_count: int = 0
    warning_count: int = 0
    invalid_timing_warning_count: int = 0
    timeline_start: float | None = None
    timeline_end: float | None = None
    long_gap_count: int = 0
    repeated_token_ratio: float = 0.0
    hallucination_warning_count: int = 0
    heuristic_score: float = 0.0
    alignment_score: float | None = None
    low_confidence: bool = True
    warnings: list[str] | None = None


@dataclass(frozen=True)
class DiagnosticReport:
    candidates: list[CandidateDiagnostic]
    recommendation: str
    decision: WhisperInputSelectionDecision
    used_alignment: bool
    notes: list[str]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Manual diagnostic for comparing raw audio vs user-supplied Demucs vocals. "
            "Diagnostic only, not a production decision. This can load a Whisper model "
            "and use CPU/GPU resources; use short audio, ideally 10-30 seconds."
        )
    )
    parser.add_argument("--raw-audio-path", required=True)
    parser.add_argument("--vocals-audio-path", default=None)
    parser.add_argument("--lyrics-text", default=None)
    parser.add_argument("--lyrics-file", default=None)
    parser.add_argument("--model", default="medium")
    parser.add_argument("--language", default=None)
    parser.add_argument("--device", default="auto")
    parser.add_argument("--compute-type", default=None)
    parser.add_argument("--preview-words", type=int, default=20)
    parser.add_argument(
        "--profile",
        action="append",
        default=None,
        help=(
            "Whisper diagnostic profile. Can be repeated or comma-separated. "
            f"Use 'all' to compare all profiles. Default: {DEFAULT_WHISPER_PROFILE}."
        ),
    )
    return parser


def resolve_audio_path(value: str) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = SERVICE_ROOT / path
    return path.resolve()


def load_lyrics_text(args: argparse.Namespace) -> str | None:
    if args.lyrics_text:
        return args.lyrics_text
    if args.lyrics_file:
        lyrics_path = resolve_audio_path(args.lyrics_file)
        return lyrics_path.read_text(encoding="utf-8")
    return None


def run_diagnostic(
    args: argparse.Namespace,
    *,
    engine_builder: Callable[..., Callable[[Path, TimelineProviderContext], Any]]
    = build_faster_whisper_engine,
    alignment_service: ExternalLyricsAlignmentService | None = None,
) -> tuple[int, str]:
    print(
        "Warning: this diagnostic can load a Whisper model and use CPU/GPU resources. "
        "Use short audio, ideally 10-30 seconds. Diagnostic only, not a production decision.",
        file=sys.stderr,
    )

    try:
        profiles = expand_profile_names(args.profile)
    except ValueError as exc:
        return 2, f"Error: {exc}"

    try:
        engine = engine_builder(
            model=args.model,
            language=args.language,
            device=args.device,
            compute_type=args.compute_type,
        )
    except RuntimeError as exc:
        return 2, f"Error: {exc}"

    try:
        lyrics_text = load_lyrics_text(args)
    except OSError as exc:
        return 2, f"Error: could not read lyrics file: {exc}"

    candidates = [("raw", resolve_audio_path(args.raw_audio_path))]
    if args.vocals_audio_path:
        candidates.append(("demucs_vocals", resolve_audio_path(args.vocals_audio_path)))

    provider = EngineWhisperTimelineProvider(engine)
    service = alignment_service or ExternalLyricsAlignmentService()
    report = build_diagnostic_report(
        candidates=candidates,
        profiles=profiles,
        provider=provider,
        lyrics_text=lyrics_text,
        alignment_service=service,
    )
    return 0, format_report(report, preview_words=args.preview_words)


def build_diagnostic_report(
    *,
    candidates: list[tuple[str, Path]],
    profiles: list[WhisperProfile],
    provider: EngineWhisperTimelineProvider,
    lyrics_text: str | None,
    alignment_service: ExternalLyricsAlignmentService,
) -> DiagnosticReport:
    results = [
        diagnose_candidate(
            candidate_name=name,
            profile=profile,
            audio_path=audio_path,
            provider=provider,
            lyrics_text=lyrics_text,
            alignment_service=alignment_service,
        )
        for name, audio_path in candidates
        for profile in profiles
    ]
    notes = ["diagnostic only, not a production decision"]
    if len(results) == 1:
        notes.append("no comparison candidate was available")
    decision = WhisperInputSelectionPolicy().select(
        [_to_policy_metrics(candidate) for candidate in results],
        used_alignment=bool(lyrics_text),
    )
    return DiagnosticReport(
        candidates=results,
        recommendation=format_recommendation(decision),
        decision=decision,
        used_alignment=bool(lyrics_text),
        notes=notes,
    )


def diagnose_candidate(
    *,
    candidate_name: str,
    profile: WhisperProfile,
    audio_path: Path,
    provider: EngineWhisperTimelineProvider,
    lyrics_text: str | None,
    alignment_service: ExternalLyricsAlignmentService,
) -> CandidateDiagnostic:
    context = TimelineProviderContext(
        profile=profile.name,
        profile_config=profile.to_dict(),
    )
    timeline = provider.get_timeline(
        audio_path,
        task_id=f"manual-diagnostic-{candidate_name}-{profile.name}",
        context=context,
    )
    if timeline is None:
        return CandidateDiagnostic(
            candidate_name=candidate_name,
            profile_name=profile.name,
            audio_path=audio_path,
            available=False,
            warning_count=len(context.warnings),
            invalid_timing_warning_count=_count_invalid_timing_warnings(context.warnings),
            hallucination_warning_count=_count_hallucination_warnings(context.warnings),
            warnings=list(context.warnings),
        )

    warnings = [*context.warnings, *timeline.warnings]
    alignment_score = None
    low_confidence = not timeline.has_word_timestamps or timeline.word_count == 0
    if lyrics_text:
        alignment = alignment_service.align(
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

    heuristic_score = score_timeline(timeline, warnings)
    return CandidateDiagnostic(
        candidate_name=candidate_name,
        profile_name=profile.name,
        audio_path=audio_path,
        available=True,
        has_word_timestamps=timeline.has_word_timestamps,
        word_count=timeline.word_count,
        warning_count=len(warnings),
        invalid_timing_warning_count=_count_invalid_timing_warnings(warnings),
        timeline_start=timeline.start,
        timeline_end=timeline.end,
        long_gap_count=count_long_gaps(timeline),
        repeated_token_ratio=repeated_token_ratio(timeline),
        hallucination_warning_count=_count_hallucination_warnings(warnings),
        heuristic_score=heuristic_score,
        alignment_score=alignment_score,
        low_confidence=low_confidence,
        warnings=warnings,
    )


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
    count = 0
    for left, right in zip(timeline.words, timeline.words[1:]):
        if right.start - left.end >= LONG_GAP_SECONDS:
            count += 1
    return count


def repeated_token_ratio(timeline: WhisperWordTimeline) -> float:
    if timeline.word_count < 2:
        return 0.0
    repeated = 0
    for left, right in zip(timeline.words, timeline.words[1:]):
        if left.word_normalized and left.word_normalized == right.word_normalized:
            repeated += 1
    return round(repeated / max(1, timeline.word_count - 1), 4)


def format_recommendation(decision: WhisperInputSelectionDecision) -> str:
    if decision.recommendation in {RECOMMEND_INCONCLUSIVE, RECOMMEND_UNAVAILABLE}:
        return decision.recommendation
    if decision.selected_profile:
        return f"{decision.recommendation}:{decision.selected_profile}"
    return decision.recommendation


def _to_policy_metrics(candidate: CandidateDiagnostic) -> WhisperCandidateProfileMetrics:
    return WhisperCandidateProfileMetrics(
        candidate_name=candidate.candidate_name,
        profile_name=candidate.profile_name,
        available=candidate.available,
        has_word_timestamps=candidate.has_word_timestamps,
        word_count=candidate.word_count,
        invalid_timing_warning_count=candidate.invalid_timing_warning_count,
        long_gap_count=candidate.long_gap_count,
        repeated_token_ratio=candidate.repeated_token_ratio,
        heuristic_score=candidate.heuristic_score,
        alignment_score=candidate.alignment_score,
        low_confidence=candidate.low_confidence,
    )


def format_report(report: DiagnosticReport, *, preview_words: int = 20) -> str:
    lines = [
        "Whisper input diagnostic",
        "diagnostic_only: true",
        f"used_alignment: {report.used_alignment}",
        f"recommendation: {report.recommendation}",
        f"decision_confidence: {report.decision.confidence}",
        f"decision_reason: {report.decision.reason}",
        f"notes: {'; '.join(report.notes)}",
        "candidates:",
    ]
    for candidate in report.candidates:
        lines.extend(format_candidate(candidate))
    return "\n".join(lines)


def format_candidate(candidate: CandidateDiagnostic) -> list[str]:
    return [
        f"- candidate_name: {candidate.candidate_name}",
        f"  profile_name: {candidate.profile_name}",
        f"  audio_path: {candidate.audio_path}",
        f"  available: {candidate.available}",
        f"  has_word_timestamps: {candidate.has_word_timestamps}",
        f"  word_count: {candidate.word_count}",
        f"  warning_count: {candidate.warning_count}",
        f"  invalid_timing_warning_count: {candidate.invalid_timing_warning_count}",
        f"  timeline_start: {_format_optional_float(candidate.timeline_start)}",
        f"  timeline_end: {_format_optional_float(candidate.timeline_end)}",
        f"  long_gap_count: {candidate.long_gap_count}",
        f"  repeated_token_ratio: {candidate.repeated_token_ratio:.4f}",
        f"  hallucination_warning_count: {candidate.hallucination_warning_count}",
        f"  heuristic_score: {candidate.heuristic_score:.4f}",
        f"  alignment_score: {_format_optional_float(candidate.alignment_score)}",
        f"  low_confidence: {candidate.low_confidence}",
        f"  warnings: {'; '.join(candidate.warnings or []) if candidate.warnings else '-'}",
    ]


def _format_optional_float(value: float | None) -> str:
    return "-" if value is None else f"{value:.4f}"


def _count_invalid_timing_warnings(warnings: list[str]) -> int:
    return sum(1 for warning in warnings if "invalid timing" in warning)


def _count_hallucination_warnings(warnings: list[str]) -> int:
    return sum(
        1
        for warning in warnings
        if "hallucination" in warning or "thanks for watching" in warning
    )


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    exit_code, message = run_diagnostic(args)
    stream = sys.stderr if exit_code else sys.stdout
    print(message, file=stream)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
