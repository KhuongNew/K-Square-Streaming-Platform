from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable
import logging

from ai_lyric_system.ai_worker.errors import AIJobError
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
logger = logging.getLogger(__name__)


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

    built_transcribe_func: TranscribeFunc | None = None

    def lazy_transcribe(audio_path: Path, context: TimelineProviderContext):
        nonlocal built_transcribe_func
        if built_transcribe_func is None:
            built_transcribe_func = engine_builder(config)
        return built_transcribe_func(audio_path, context)

    return EngineWhisperTimelineProvider(lazy_transcribe, raise_errors=True)


def build_faster_whisper_transcribe_func(config: WhisperRuntimeConfig) -> TranscribeFunc:
    profile = get_whisper_profile(config.profile)
    device = _resolve_device(config.device)
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except Exception as exc:
        raise AIJobError(
            "MODEL_LOAD_FAILED",
            "Faster-Whisper runtime is not available",
        ) from exc

    try:
        model_kwargs: dict[str, Any] = {"device": device}
        if config.compute_type:
            model_kwargs["compute_type"] = config.compute_type
        whisper_model = WhisperModel(config.model, **model_kwargs)
    except Exception as exc:
        raise AIJobError(
            "MODEL_LOAD_FAILED",
            f"Could not load configured Whisper model '{config.model}'",
        ) from exc

    profile_config = profile.to_dict()

    def transcribe(audio_path: Path, context: TimelineProviderContext):
        options = dict(profile_config)
        if config.language:
            options["language"] = config.language
        try:
            segments, _info = whisper_model.transcribe(str(audio_path), **options)
            return segments
        except Exception as exc:
            raise AIJobError(
                "TRANSCRIPTION_FAILED",
                "Whisper transcription failed",
            ) from exc

    return transcribe


def _resolve_device(requested: str) -> str:
    normalized = str(requested or "auto").strip().lower()
    try:
        import torch

        cuda_available = bool(torch.cuda.is_available())
        gpu_name = torch.cuda.get_device_name(0) if cuda_available else None
    except Exception:
        cuda_available = False
        gpu_name = None

    if normalized == "cuda" and not cuda_available:
        raise AIJobError(
            "CUDA_UNAVAILABLE",
            "AI_DEVICE=cuda was requested but PyTorch cannot access CUDA",
        )
    selected = "cuda" if normalized == "auto" and cuda_available else normalized
    if selected == "auto":
        selected = "cpu"
    logger.info("Whisper device selected: %s%s", selected, f" ({gpu_name})" if gpu_name else "")
    return selected
