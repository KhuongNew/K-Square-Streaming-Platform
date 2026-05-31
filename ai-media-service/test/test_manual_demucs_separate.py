from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = SERVICE_ROOT.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from scripts import manual_demucs_separate as manual_demucs  # noqa: E402


def make_audio(tmp_path: Path) -> Path:
    audio_path = tmp_path / "song.mp3"
    audio_path.write_bytes(b"fake audio")
    return audio_path


def make_args(
    audio_path: Path,
    *,
    output_dir: Path,
    force: bool = False,
) -> argparse.Namespace:
    return argparse.Namespace(
        audio_path=str(audio_path),
        output_dir=str(output_dir),
        model="htdemucs",
        device="auto",
        force=force,
        keep_extra_stems=False,
    )


def test_help_works_without_running_demucs() -> None:
    script = SERVICE_ROOT / "scripts" / "manual_demucs_separate.py"

    result = subprocess.run(
        [sys.executable, str(script), "--help"],
        cwd=PROJECT_ROOT,
        text=True,
        capture_output=True,
        check=False,
    )

    assert result.returncode == 0
    assert "--audio-path" in result.stdout
    assert "Manual Demucs vocals separation" in result.stdout


def test_cli_fake_runner_path_succeeds(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    calls = []

    def runner_builder():
        def runner(path: Path, output_dir: Path, config):
            calls.append((path, output_dir, config))
            vocals = output_dir / "vocals.wav"
            vocals.write_bytes(b"vocals")
            return vocals

        return runner

    code, message = manual_demucs.run_manual(
        make_args(audio_path, output_dir=tmp_path / "outputs" / "demucs"),
        runner_builder=runner_builder,
    )

    assert code == 0
    assert len(calls) == 1
    assert "input_audio_path:" in message
    assert "vocals_path:" in message
    assert "reused_existing: False" in message


def test_cli_reuses_existing_vocals(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    output_dir = tmp_path / "outputs" / "demucs"
    calls = []

    def runner_builder():
        def runner(path: Path, demucs_output_dir: Path, config):
            calls.append(path)
            vocals = demucs_output_dir / "vocals.wav"
            vocals.write_bytes(b"vocals")
            return vocals

        return runner

    first_code, _ = manual_demucs.run_manual(
        make_args(audio_path, output_dir=output_dir),
        runner_builder=runner_builder,
    )
    second_code, second_message = manual_demucs.run_manual(
        make_args(audio_path, output_dir=output_dir),
        runner_builder=runner_builder,
    )

    assert first_code == 0
    assert second_code == 0
    assert len(calls) == 1
    assert "reused_existing: True" in second_message


def test_cli_runner_failure_returns_nonzero(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def runner_builder():
        def runner(path: Path, output_dir: Path, config):
            raise RuntimeError("boom")

        return runner

    code, message = manual_demucs.run_manual(
        make_args(audio_path, output_dir=tmp_path / "outputs" / "demucs"),
        runner_builder=runner_builder,
    )

    assert code == 2
    assert "error: Demucs separation failed: boom" in message


def test_cli_runner_builder_failure_returns_nonzero(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def runner_builder():
        raise RuntimeError("demucs missing")

    code, message = manual_demucs.run_manual(
        make_args(audio_path, output_dir=tmp_path / "outputs" / "demucs"),
        runner_builder=runner_builder,
    )

    assert code == 2
    assert "could not initialize Demucs runner: demucs missing" in message


def test_cli_missing_audio_returns_nonzero(tmp_path: Path) -> None:
    calls = []

    def runner_builder():
        def runner(path: Path, output_dir: Path, config):
            calls.append(path)
            return output_dir / "vocals.wav"

        return runner

    code, message = manual_demucs.run_manual(
        make_args(tmp_path / "missing.mp3", output_dir=tmp_path / "outputs" / "demucs"),
        runner_builder=runner_builder,
    )

    assert code == 2
    assert "input audio path does not exist or is not a file" in message
    assert calls == []
