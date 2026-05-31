from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from ai_lyric_system.config.settings import ServiceSettings, load_settings
from ai_lyric_system.core.paths import get_output_dir
from ai_lyric_system.database.hasher import generate_audio_sha256


@dataclass(frozen=True)
class DemucsRuntimeConfig:
    model: str = "htdemucs"
    device: str = "auto"
    force: bool = False
    keep_extra_stems: bool = False


@dataclass(frozen=True)
class DemucsSeparationResult:
    input_audio_path: Path
    vocals_path: Path | None
    output_dir: Path
    reused_existing: bool = False
    warnings: list[str] = field(default_factory=list)
    error: str | None = None


class DemucsRunner(Protocol):
    def __call__(
        self,
        audio_path: Path,
        output_dir: Path,
        config: DemucsRuntimeConfig,
    ) -> Path:
        ...


def build_demucs_runtime_config_from_settings(
    settings: ServiceSettings | None = None,
    *,
    force: bool = False,
    keep_extra_stems: bool = False,
) -> DemucsRuntimeConfig:
    settings = settings or load_settings()
    return DemucsRuntimeConfig(
        model=settings.demucs_model,
        device=settings.demucs_device,
        force=force,
        keep_extra_stems=keep_extra_stems,
    )


class ManualDemucsService:
    def __init__(
        self,
        *,
        base_output_dir: Path | None = None,
        runner: DemucsRunner | None = None,
    ) -> None:
        self.base_output_dir = (base_output_dir or (get_output_dir() / "demucs")).resolve()
        self.runner = runner

    def separate(
        self,
        audio_path: Path,
        *,
        config: DemucsRuntimeConfig | None = None,
    ) -> DemucsSeparationResult:
        config = config or DemucsRuntimeConfig()
        input_audio_path = audio_path.expanduser().resolve()
        output_dir = self.base_output_dir

        if not input_audio_path.is_file():
            return DemucsSeparationResult(
                input_audio_path=input_audio_path,
                vocals_path=None,
                output_dir=output_dir,
                error="input audio path does not exist or is not a file",
            )

        try:
            audio_hash = generate_audio_sha256(input_audio_path)
            output_dir = (self.base_output_dir / audio_hash).resolve()
            self._ensure_within_base(output_dir)
            vocals_path = (output_dir / "vocals.wav").resolve()
            self._ensure_within_base(vocals_path)
        except Exception as exc:
            return DemucsSeparationResult(
                input_audio_path=input_audio_path,
                vocals_path=None,
                output_dir=output_dir,
                error=f"could not prepare safe Demucs output path: {exc}",
            )

        if vocals_path.is_file() and not config.force:
            return DemucsSeparationResult(
                input_audio_path=input_audio_path,
                vocals_path=vocals_path,
                output_dir=output_dir,
                reused_existing=True,
            )

        if self.runner is None:
            return DemucsSeparationResult(
                input_audio_path=input_audio_path,
                vocals_path=None,
                output_dir=output_dir,
                error="Demucs runner is not configured",
            )

        output_dir.mkdir(parents=True, exist_ok=True)
        try:
            runner_vocals_path = self.runner(input_audio_path, output_dir, config)
            normalized_vocals_path = self._normalize_runner_vocals_path(
                Path(runner_vocals_path),
                output_dir=output_dir,
                vocals_path=vocals_path,
            )
        except Exception as exc:
            return DemucsSeparationResult(
                input_audio_path=input_audio_path,
                vocals_path=None,
                output_dir=output_dir,
                error=f"Demucs separation failed: {exc}",
            )

        return DemucsSeparationResult(
            input_audio_path=input_audio_path,
            vocals_path=normalized_vocals_path,
            output_dir=output_dir,
            reused_existing=False,
        )

    def _normalize_runner_vocals_path(
        self,
        runner_vocals_path: Path,
        *,
        output_dir: Path,
        vocals_path: Path,
    ) -> Path:
        candidate = runner_vocals_path.expanduser().resolve()
        self._ensure_within_base(candidate)
        candidate.relative_to(output_dir)
        if not candidate.is_file():
            raise FileNotFoundError("Demucs runner did not produce vocals.wav")

        if candidate != vocals_path:
            shutil.copyfile(candidate, vocals_path)
        if not vocals_path.is_file():
            raise FileNotFoundError("normalized vocals.wav was not created")
        return vocals_path

    def _ensure_within_base(self, path: Path) -> None:
        path.resolve().relative_to(self.base_output_dir)


def build_real_demucs_runner() -> DemucsRunner:
    def run_demucs(audio_path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        command = [
            "demucs",
            "--two-stems",
            "vocals",
            "-n",
            config.model,
            "-o",
            str(output_dir),
        ]
        if config.device and config.device != "auto":
            command.extend(["-d", config.device])
        command.append(str(audio_path))

        try:
            completed = subprocess.run(
                command,
                check=False,
                capture_output=True,
                text=True,
            )
        except FileNotFoundError as exc:
            raise RuntimeError(
                "Demucs executable was not found. Install/enable Demucs before running "
                "this manual separation utility."
            ) from exc

        if completed.returncode != 0:
            stderr = (completed.stderr or completed.stdout or "").strip()
            raise RuntimeError(stderr or f"Demucs exited with code {completed.returncode}")

        vocals_candidates = sorted(output_dir.rglob("vocals.wav"))
        if not vocals_candidates:
            raise RuntimeError("Demucs completed but vocals.wav was not found")
        return vocals_candidates[0]

    return run_demucs
