from __future__ import annotations

import argparse
from pathlib import Path
import sys
from typing import Callable


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.core.paths import get_output_dir  # noqa: E402
from ai_lyric_system.orchestration.demucs_runtime import (  # noqa: E402
    DemucsRuntimeConfig,
    DemucsRunner,
    ManualDemucsService,
    build_real_demucs_runner,
)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Manual Demucs vocals separation. This can use CPU/GPU resources and may take "
            "a long time. It is not wired into production jobs."
        )
    )
    parser.add_argument("--audio-path", required=True)
    parser.add_argument("--output-dir", default=None)
    parser.add_argument("--model", default="htdemucs")
    parser.add_argument("--device", default="auto")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--keep-extra-stems", action="store_true")
    return parser


def resolve_audio_path(value: str) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = SERVICE_ROOT / path
    return path.resolve()


def resolve_output_dir(value: str | None) -> Path:
    if not value:
        return (get_output_dir() / "demucs").resolve()
    path = Path(value)
    if not path.is_absolute():
        path = SERVICE_ROOT / path
    return path.resolve()


def run_manual(
    args: argparse.Namespace,
    *,
    runner_builder: Callable[[], DemucsRunner] = build_real_demucs_runner,
) -> tuple[int, str]:
    audio_path = resolve_audio_path(args.audio_path)
    base_output_dir = resolve_output_dir(args.output_dir)
    config = DemucsRuntimeConfig(
        model=args.model,
        device=args.device,
        force=args.force,
        keep_extra_stems=args.keep_extra_stems,
    )

    try:
        runner = runner_builder()
    except Exception as exc:
        return 2, f"Error: could not initialize Demucs runner: {exc}"

    service = ManualDemucsService(base_output_dir=base_output_dir, runner=runner)
    result = service.separate(audio_path, config=config)
    message = _format_result(result)
    return (2 if result.error else 0), message


def _format_result(result) -> str:
    lines = [
        f"input_audio_path: {_display_path(result.input_audio_path)}",
        f"output_dir: {_display_path(result.output_dir)}",
        f"vocals_path: {_display_path(result.vocals_path) if result.vocals_path else '-'}",
        f"reused_existing: {result.reused_existing}",
        f"warnings: {'; '.join(result.warnings) if result.warnings else '-'}",
    ]
    if result.error:
        lines.append(f"error: {result.error}")
    return "\n".join(lines)


def _display_path(path: Path | None) -> str:
    if path is None:
        return "-"
    try:
        return path.resolve().relative_to(SERVICE_ROOT).as_posix()
    except ValueError:
        return str(path)


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    print(
        "Warning: Demucs separation can use CPU/GPU resources and may take time. "
        "Use this manual utility only when you explicitly want a vocals stem.",
        file=sys.stderr,
    )
    exit_code, message = run_manual(args)
    stream = sys.stdout if exit_code == 0 else sys.stderr
    print(message, file=stream)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
