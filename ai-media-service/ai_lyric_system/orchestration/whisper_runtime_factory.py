from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from ai_lyric_system.config.settings import ServiceSettings, load_settings
from ai_lyric_system.orchestration.lyrics_runtime_services import (
    TimelineProviderContext,
    UnavailableWhisperTimelineProvider,
    WhisperTimelineProvider,
)
from ai_lyric_system.orchestration.whisper_profiles import (
    DEFAULT_WHISPER_PROFILE,
    get_whisper_profile,
)
from ai_lyric_system.orchestration.whisper_timeline_provider import (
    EngineWhisperTimelineProvider,
)


TranscribeFunc = Callable[[Path, TimelineProviderContext], Any]
EngineBuilder = Callable[["WhisperRuntimeConfig"], TranscribeFunc]


@dataclass(frozen=True)
class WhisperRuntimeConfig:
    enabled: bool = False
    model: str = "medium"
    device: str = "auto"
    compute_type: str | None = None
    language: str | None = None
    profile: str = DEFAULT_WHISPER_PROFILE


class ConfiguredUnavailableWhisperTimelineProvider(UnavailableWhisperTimelineProvider):
    def __init__(self, warning: str) -> None:
        self.warning = warning


def build_whisper_runtime_config_from_settings(
    settings: ServiceSettings | None = None,
) -> WhisperRuntimeConfig:
    settings = settings or load_settings()
    return WhisperRuntimeConfig(
        enabled=settings.enable_real_whisper,
        model=settings.whisper_model,
        device=settings.whisper_device,
        compute_type=settings.whisper_compute_type,
        profile=settings.whisper_profile,
    )


def build_whisper_timeline_provider(
    config: WhisperRuntimeConfig | None = None,
    transcribe_func: TranscribeFunc | None = None,
    engine_builder: EngineBuilder | None = None,
) -> WhisperTimelineProvider:
    if callable(config) and transcribe_func is None:
        transcribe_func = config
        config = None

    if callable(transcribe_func):
        return EngineWhisperTimelineProvider(transcribe_func)

    if config is None or not config.enabled:
        return UnavailableWhisperTimelineProvider()

    if engine_builder is None:
        return ConfiguredUnavailableWhisperTimelineProvider(
            "Whisper runtime is enabled but no engine builder is configured"
        )

    try:
        built_transcribe_func = engine_builder(config)
    except Exception as exc:
        return ConfiguredUnavailableWhisperTimelineProvider(
            f"Whisper runtime engine builder failed: {exc}"
        )

    return EngineWhisperTimelineProvider(built_transcribe_func)


def build_faster_whisper_transcribe_func(config: WhisperRuntimeConfig) -> TranscribeFunc:
    profile = get_whisper_profile(config.profile)
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except Exception as exc:
        raise RuntimeError(
            "Could not import faster_whisper. Install/enable the existing Whisper runtime "
            "before enabling the lyrics Whisper provider."
        ) from exc

    try:
        model_kwargs: dict[str, Any] = {"device": config.device}
        if config.compute_type:
            model_kwargs["compute_type"] = config.compute_type
        whisper_model = WhisperModel(config.model, **model_kwargs)
    except Exception as exc:
        raise RuntimeError(f"Could not load Whisper model '{config.model}': {exc}") from exc

    profile_config = profile.to_dict()

    def transcribe(audio_path: Path, context: TimelineProviderContext):
        options = dict(profile_config)
        if config.language:
            options["language"] = config.language
        segments, _info = whisper_model.transcribe(str(audio_path), **options)
        return segments

    return transcribe
