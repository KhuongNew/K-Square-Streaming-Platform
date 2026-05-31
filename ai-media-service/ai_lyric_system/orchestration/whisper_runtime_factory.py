from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

from ai_lyric_system.orchestration.lyrics_runtime_services import (
    TimelineProviderContext,
    UnavailableWhisperTimelineProvider,
    WhisperTimelineProvider,
)
from ai_lyric_system.orchestration.whisper_timeline_provider import (
    EngineWhisperTimelineProvider,
)


TranscribeFunc = Callable[[Path, TimelineProviderContext], Any]


def build_whisper_timeline_provider(
    transcribe_func: TranscribeFunc | None = None,
) -> WhisperTimelineProvider:
    if transcribe_func is None:
        return UnavailableWhisperTimelineProvider()
    return EngineWhisperTimelineProvider(transcribe_func)
