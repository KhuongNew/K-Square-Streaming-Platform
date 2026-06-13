from __future__ import annotations

import shutil
from pathlib import Path

from ai_lyric_system.orchestration.demucs_runtime import (
    DemucsRuntimeConfig,
    ManualDemucsService,
    build_real_demucs_runner,
)
from ai_lyric_system.orchestration.lyrics_runtime_services import (
    TimelineProviderContext,
    WhisperTimelineProvider,
)


class DemucsWhisperTimelineProvider(WhisperTimelineProvider):
    def __init__(
        self,
        whisper_provider: WhisperTimelineProvider,
        *,
        temp_root: Path,
        model: str,
        device: str,
    ) -> None:
        self.whisper_provider = whisper_provider
        self.temp_root = temp_root.resolve()
        self.model = model
        self.device = device

    def get_timeline(
        self,
        audio_path: Path,
        *,
        task_id: str,
        context: TimelineProviderContext,
    ):
        service = ManualDemucsService(
            base_output_dir=self.temp_root / "demucs",
            runner=build_real_demucs_runner(),
        )
        result = service.separate(
            audio_path,
            config=DemucsRuntimeConfig(
                model=self.model,
                device=self.device,
                force=True,
            ),
        )
        try:
            if result.vocals_path is None:
                context.warnings.append(result.error or "Demucs did not produce vocals")
                return self.whisper_provider.get_timeline(
                    audio_path,
                    task_id=task_id,
                    context=context,
                )
            return self.whisper_provider.get_timeline(
                result.vocals_path,
                task_id=task_id,
                context=context,
            )
        finally:
            if result.output_dir != self.temp_root:
                shutil.rmtree(result.output_dir, ignore_errors=True)
