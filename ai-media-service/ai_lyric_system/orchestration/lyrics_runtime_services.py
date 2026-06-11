from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline


@dataclass(frozen=True)
class TimelineProviderContext:
    requested_outputs: list[str] | None = None
    profile: str = "quality"
    title: str | None = None
    artist: str | None = None
    profile_config: dict[str, Any] | None = None
    warnings: list[str] = field(default_factory=list)


class WhisperTimelineProvider:
    def get_timeline(
        self,
        audio_path: Path,
        *,
        task_id: str,
        context: TimelineProviderContext,
    ) -> WhisperWordTimeline | None:
        raise NotImplementedError


class UnavailableWhisperTimelineProvider(WhisperTimelineProvider):
    warning = (
        "Whisper timeline provider is not configured; "
        "AI_ONLY and ALIGN_EXTERNAL_LYRICS cannot generate timed outputs"
    )

    def get_timeline(
        self,
        audio_path: Path,
        *,
        task_id: str,
        context: TimelineProviderContext,
    ) -> WhisperWordTimeline | None:
        context.warnings.append(self.warning)
        return None
