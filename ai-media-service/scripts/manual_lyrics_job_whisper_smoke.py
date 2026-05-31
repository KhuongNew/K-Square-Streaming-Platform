from __future__ import annotations

import argparse
from pathlib import Path
import sys
from typing import Callable
from uuid import uuid4


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.external_lyrics_alignment import (  # noqa: E402
    ExternalLyricsAlignmentRequest,
    ExternalLyricsAlignmentService,
)
from ai_lyric_system.orchestration.ai_only_transcription import (  # noqa: E402
    AIOnlyTranscriptionRequest,
    AIOnlyTranscriptionService,
)
from ai_lyric_system.orchestration.lyrics_runtime_services import (  # noqa: E402
    TimelineProviderContext,
    WhisperTimelineProvider,
)
from ai_lyric_system.orchestration.whisper_runtime_factory import (  # noqa: E402
    WhisperRuntimeConfig,
    build_faster_whisper_transcribe_func,
    build_whisper_timeline_provider,
)
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402


MODE_ALIGN_EXTERNAL = "align_external"
MODE_AI_ONLY = "ai_only"
DEFAULT_OUTPUTS = "srt,vtt,lrc,json"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Manual lyrics job Whisper smoke. This can load a Whisper model and use CPU/GPU "
            "resources. Use short audio, ideally 10-30 seconds."
        )
    )
    parser.add_argument("--audio-path", required=True)
    parser.add_argument("--mode", required=True, choices=[MODE_ALIGN_EXTERNAL, MODE_AI_ONLY])
    parser.add_argument("--lyrics-text", default=None)
    parser.add_argument("--lyrics-file", default=None)
    parser.add_argument("--model", default="medium")
    parser.add_argument("--language", default=None)
    parser.add_argument("--device", default="auto")
    parser.add_argument("--compute-type", default=None)
    parser.add_argument("--profile", default="lyrics_vad_off")
    parser.add_argument("--requested-outputs", default=DEFAULT_OUTPUTS)
    parser.add_argument("--preview-result", action="store_true")
    return parser


def resolve_audio_path(value: str) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = SERVICE_ROOT / path
    return path.resolve()


def read_lyrics_text(*, lyrics_text: str | None, lyrics_file: str | None) -> str | None:
    if lyrics_text:
        return lyrics_text
    if not lyrics_file:
        return None
    path = Path(lyrics_file)
    if not path.is_absolute():
        path = SERVICE_ROOT / path
    return path.read_text(encoding="utf-8")


def parse_requested_outputs(value: str | None) -> list[str]:
    if not value:
        return ["srt", "vtt", "lrc", "json"]
    return [item.strip().lower() for item in value.split(",") if item.strip()]


def build_real_provider(args: argparse.Namespace) -> WhisperTimelineProvider:
    config = WhisperRuntimeConfig(
        enabled=True,
        model=args.model,
        device=args.device,
        compute_type=args.compute_type,
        language=args.language,
        profile=args.profile,
    )
    return build_whisper_timeline_provider(
        config=config,
        engine_builder=build_faster_whisper_transcribe_func,
    )


def run_smoke(
    args: argparse.Namespace,
    *,
    provider_builder: Callable[[argparse.Namespace], WhisperTimelineProvider] = build_real_provider,
    storage: OutputStorage | None = None,
    task_id_factory: Callable[[], str] = lambda: f"manual-{uuid4().hex}",
) -> tuple[int, str]:
    if args.mode == MODE_ALIGN_EXTERNAL and not (args.lyrics_text or args.lyrics_file):
        return 2, "Error: align_external mode requires --lyrics-text or --lyrics-file"
    if args.mode == MODE_AI_ONLY and (args.lyrics_text or args.lyrics_file):
        return 2, "Error: ai_only mode does not accept --lyrics-text or --lyrics-file"

    audio_path = resolve_audio_path(args.audio_path)
    if not audio_path.is_file():
        return 2, f"Error: audio_path does not exist or is not a file: {audio_path}"

    task_id = task_id_factory()
    requested_outputs = parse_requested_outputs(args.requested_outputs)
    context = TimelineProviderContext(
        requested_outputs=requested_outputs,
        profile=args.profile,
        warnings=[],
    )

    try:
        provider = provider_builder(args)
        timeline = provider.get_timeline(audio_path, task_id=task_id, context=context)
    except Exception as exc:
        return 2, f"Error: Whisper provider failed: {exc}"

    if timeline is None:
        warning_text = "; ".join(context.warnings) if context.warnings else "provider returned no timeline"
        return 2, f"Error: Whisper timeline unavailable: {warning_text}"

    output_storage = storage or OutputStorage()
    if args.mode == MODE_ALIGN_EXTERNAL:
        lyrics_text = read_lyrics_text(
            lyrics_text=args.lyrics_text,
            lyrics_file=args.lyrics_file,
        )
        result = ExternalLyricsAlignmentService().align(
            ExternalLyricsAlignmentRequest(
                whisper_timeline=timeline,
                lyrics_text=lyrics_text,
                requested_outputs=requested_outputs,
            )
        )
        route = "ALIGN_EXTERNAL_LYRICS"
    else:
        result = AIOnlyTranscriptionService().build_outputs(
            AIOnlyTranscriptionRequest(
                whisper_timeline=timeline,
                requested_outputs=requested_outputs,
            )
        )
        route = "AI_ONLY"

    warnings = [*context.warnings, *result.warnings]
    if not result.outputs:
        return 3, _format_summary(
            task_id=task_id,
            route=route,
            low_confidence=result.low_confidence,
            output_files={},
            warnings=[*warnings, "no outputs were generated"],
            preview=None,
        )

    stored = output_storage.persist_job_outputs(task_id=task_id, outputs=result.outputs)
    preview = result.outputs if args.preview_result else None
    return 0, _format_summary(
        task_id=task_id,
        route=route,
        low_confidence=result.low_confidence,
        output_files=stored.files,
        warnings=warnings,
        preview=preview,
    )


def _format_summary(
    *,
    task_id: str,
    route: str,
    low_confidence: bool,
    output_files: dict[str, str],
    warnings: list[str],
    preview: dict[str, str] | None,
) -> str:
    lines = [
        f"task_id: {task_id}",
        f"route: {route}",
        f"low_confidence: {low_confidence}",
        "output_files:",
    ]
    if output_files:
        for output_name, output_path in sorted(output_files.items()):
            lines.append(f"  {output_name}: {output_path}")
    else:
        lines.append("  -")
    lines.append(f"warnings: {'; '.join(warnings) if warnings else '-'}")
    if preview:
        lines.append("preview_result:")
        for output_name, value in sorted(preview.items()):
            first_line = str(value).splitlines()[0] if str(value).splitlines() else ""
            lines.append(f"  {output_name}: {first_line}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    print(
        "Warning: this manual smoke can load a Whisper model and use CPU/GPU resources. "
        "Use short audio, ideally 10-30 seconds. Demucs and LRCLib are not used.",
        file=sys.stderr,
    )
    exit_code, message = run_smoke(args)
    stream = sys.stdout if exit_code == 0 else sys.stderr
    print(message, file=stream)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
