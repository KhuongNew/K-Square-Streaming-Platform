from __future__ import annotations

import argparse
from pathlib import Path
import sys
from typing import Any, Callable


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.orchestration.lyrics_runtime_services import TimelineProviderContext  # noqa: E402
from ai_lyric_system.orchestration.whisper_timeline_provider import (  # noqa: E402
    EngineWhisperTimelineProvider,
)


DEFAULT_MODEL = "medium"
DEFAULT_PREVIEW_WORDS = 10


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Manual Whisper timeline smoke test. This can load a Whisper model and use "
            "CPU/GPU resources. Use short audio, ideally 10-30 seconds."
        )
    )
    parser.add_argument("--audio-path", required=True)
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--language", default=None)
    parser.add_argument("--device", default="auto")
    parser.add_argument("--compute-type", default=None)
    parser.add_argument("--preview-words", type=int, default=DEFAULT_PREVIEW_WORDS)
    return parser


def resolve_audio_path(value: str) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = SERVICE_ROOT / path
    return path.resolve()


def build_faster_whisper_engine(
    *,
    model: str,
    language: str | None,
    device: str,
    compute_type: str | None,
) -> Callable[[Path, TimelineProviderContext], Any]:
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except Exception as exc:
        raise RuntimeError(
            "Could not import faster_whisper. Install/enable the existing Whisper runtime "
            "before running this manual smoke test."
        ) from exc

    try:
        model_kwargs: dict[str, Any] = {"device": device}
        if compute_type:
            model_kwargs["compute_type"] = compute_type
        whisper_model = WhisperModel(model, **model_kwargs)
    except Exception as exc:
        raise RuntimeError(f"Could not load Whisper model '{model}': {exc}") from exc

    def transcribe(audio_path: Path, context: TimelineProviderContext):
        segments, _info = whisper_model.transcribe(
            str(audio_path),
            language=language,
            word_timestamps=True,
        )
        return segments

    return transcribe


def summarize_timeline(timeline, *, preview_words: int, warnings: list[str]) -> str:
    lines = [
        f"has_word_timestamps: {timeline.has_word_timestamps}",
        f"word_count: {timeline.word_count}",
        "preview_words:",
    ]
    for word in timeline.words[: max(0, preview_words)]:
        lines.append(
            f"  {word.index}: {word.word_original} "
            f"[{word.start:.3f} -> {word.end:.3f}]"
        )
    if not timeline.words:
        lines.append("  -")
    lines.append(f"warnings: {'; '.join(warnings) if warnings else '-'}")
    return "\n".join(lines)


def run_smoke(
    args: argparse.Namespace,
    *,
    engine_builder: Callable[..., Callable[[Path, TimelineProviderContext], Any]]
    = build_faster_whisper_engine,
) -> tuple[int, str]:
    audio_path = resolve_audio_path(args.audio_path)
    context = TimelineProviderContext(profile="manual-smoke")
    print(
        "Warning: this manual smoke test can load a Whisper model and use CPU/GPU resources. "
        "Use short audio, ideally 10-30 seconds.",
        file=sys.stderr,
    )

    try:
        engine = engine_builder(
            model=args.model,
            language=args.language,
            device=args.device,
            compute_type=args.compute_type,
        )
    except RuntimeError as exc:
        return 2, f"Error: {exc}"

    provider = EngineWhisperTimelineProvider(engine)
    timeline = provider.get_timeline(audio_path, task_id="manual-smoke", context=context)
    if timeline is None:
        return 2, f"timeline: unavailable\nwarnings: {'; '.join(context.warnings)}"

    warnings = [*context.warnings, *timeline.warnings]
    return 0, summarize_timeline(
        timeline,
        preview_words=args.preview_words,
        warnings=warnings,
    )


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    exit_code, message = run_smoke(args)
    stream = sys.stderr if exit_code else sys.stdout
    print(message, file=stream)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
