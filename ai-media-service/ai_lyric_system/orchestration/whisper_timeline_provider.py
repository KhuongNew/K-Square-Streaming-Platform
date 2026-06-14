from __future__ import annotations

from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

from ai_lyric_system.alignment.whisper_result_adapter import (
    WhisperResultAdapter,
    WhisperWordTimeline,
)
from ai_lyric_system.orchestration.lyrics_runtime_services import (
    TimelineProviderContext,
    WhisperTimelineProvider,
)


TranscribeFunc = Callable[[Path, TimelineProviderContext], Any]


class EngineWhisperTimelineProvider(WhisperTimelineProvider):
    def __init__(
        self,
        transcribe_func: TranscribeFunc,
        *,
        adapter: WhisperResultAdapter | None = None,
        raise_errors: bool = False,
    ) -> None:
        if transcribe_func is None:
            raise ValueError("transcribe_func is required")
        self.transcribe_func = transcribe_func
        self.adapter = adapter or WhisperResultAdapter()
        self.raise_errors = raise_errors

    def get_timeline(
        self,
        audio_path: Path,
        *,
        task_id: str,
        context: TimelineProviderContext,
    ) -> WhisperWordTimeline | None:
        if not audio_path.exists() or not audio_path.is_file():
            context.warnings.append("audio_path does not exist or is not a file")
            return None

        try:
            engine_result = self.transcribe_func(audio_path, context)
        except Exception as exc:
            if self.raise_errors:
                raise
            context.warnings.append(f"Whisper timeline engine failed: {exc}")
            return None

        segments = _extract_segments(engine_result)
        if segments is None:
            context.warnings.append("Whisper timeline engine returned no usable segments")
            return None

        timeline = self.adapter.to_timeline(segments)
        context.warnings.extend(timeline.warnings)
        if not timeline.words:
            context.warnings.append("Whisper timeline engine produced no usable words")
        return timeline


def _extract_segments(engine_result: Any) -> Iterable[Any] | None:
    if engine_result is None:
        return None

    if isinstance(engine_result, dict):
        segments = engine_result.get("segments")
        return segments if segments is not None else None

    if hasattr(engine_result, "segments"):
        return getattr(engine_result, "segments")

    if isinstance(engine_result, tuple):
        if not engine_result:
            return None
        return engine_result[0]

    return engine_result
