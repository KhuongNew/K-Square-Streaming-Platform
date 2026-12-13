from __future__ import annotations

from pathlib import Path
from typing import Callable

from ai_lyric_system.alignment.whisper_result_adapter import (
    WhisperResultAdapter,
    WhisperWordTimeline,
)
from ai_lyric_system.config.settings import ServiceSettings, load_settings
from ai_lyric_system.orchestration.lyrics_runtime_services import (
    TimelineProviderContext,
    WhisperTimelineProvider,
)
from ai_lyric_system.remote_session.client import RemoteSessionClient
from ai_lyric_system.remote_session.config_store import RemoteSessionConfigStore


class RemoteSessionWhisperTimelineProvider(WhisperTimelineProvider):
    """WhisperTimelineProvider delegating GPU work to a connected Kaggle/Colab Session API."""

    not_configured_warning = (
        "Remote Kaggle/Colab AI session is not configured. "
        "Open Admin AI Lyrics to connect a Kaggle or Colab notebook session."
    )

    def __init__(
        self,
        config_store: RemoteSessionConfigStore,
        *,
        settings: ServiceSettings | None = None,
        adapter: WhisperResultAdapter | None = None,
        client_factory: Callable[..., RemoteSessionClient] | None = None,
    ) -> None:
        self.config_store = config_store
        self.settings = settings or load_settings()
        self.adapter = adapter or WhisperResultAdapter()
        self.client_factory = client_factory or RemoteSessionClient

    def get_timeline(
        self,
        audio_path: Path,
        *,
        task_id: str,
        context: TimelineProviderContext,
    ) -> WhisperWordTimeline | None:
        creds = self.config_store.get_credentials()
        if creds is None:
            context.warnings.append(self.not_configured_warning)
            return None

        if not audio_path.exists() or not audio_path.is_file():
            context.warnings.append("audio_path does not exist or is not a file")
            return None

        client = self.client_factory(
            creds.session_url,
            creds.session_key,
            allow_loopback=bool(creds.allow_loopback or self.settings.remote_ai_allow_loopback),
            timeout=self.settings.remote_ai_timeout_seconds,
        )
        result = client.transcribe_audio(
            task_id,
            audio_path,
            whisper_model=creds.whisper_model,
            whisper_profile=self.settings.whisper_profile,
            enable_demucs=creds.enable_demucs,
            language=creds.language,
            poll_interval=self.settings.remote_ai_poll_interval_seconds,
            max_wait=self.settings.remote_ai_max_wait_seconds,
        )
        for warning in result.get("warnings") or []:
            if isinstance(warning, str) and warning.strip():
                context.warnings.append(warning.strip())

        timeline = self.adapter.to_timeline(result.get("segments") or [])
        context.warnings.extend(timeline.warnings)
        if not timeline.words:
            context.warnings.append("Remote Kaggle/Colab session produced no usable words")
        return timeline
