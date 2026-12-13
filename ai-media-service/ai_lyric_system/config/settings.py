from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from ai_lyric_system.core.paths import (
    get_database_path,
    get_input_dir,
    get_models_dir,
    get_output_dir,
    get_service_root,
    resolve_service_path,
)


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    value = os.getenv(name)
    if value is None:
        return default
    try:
        return int(value)
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    value = os.getenv(name)
    if value is None:
        return default
    try:
        return float(value)
    except ValueError:
        return default


def _env_path(name: str, default: Path) -> Path:
    value = os.getenv(name)
    if not value:
        return default
    return resolve_service_path(value)


@dataclass(frozen=True)
class ServiceSettings:
    service_root: Path
    input_dir: Path
    output_dir: Path
    models_dir: Path
    database_path: Path
    lyrics_db_path: Path
    redis_url: str
    redis_host: str
    redis_port: int
    redis_db: int
    transcribe_profile: str
    enable_real_whisper: bool
    whisper_model: str
    whisper_device: str
    whisper_compute_type: str | None
    whisper_compute_type_fallback: str
    whisper_profile: str
    whisper_beam_size_fast: int
    whisper_beam_size_quality: int
    whisper_word_timestamps: bool
    whisper_condition_on_previous_text: bool
    enable_demucs: bool
    demucs_model: str
    demucs_device: str
    enable_id3_metadata: bool
    enable_audio_fingerprint: bool
    enable_lrclib: bool
    enable_genius: bool
    enable_lyrics_async: bool
    lrclib_timeout_seconds: float
    genius_access_token: str | None
    subtitle_max_words_per_line: int
    subtitle_target_words_min: int
    subtitle_max_chars_per_line: int
    subtitle_min_duration: float
    subtitle_gap_threshold: float
    celery_broker_url: str
    celery_result_backend: str
    worker_concurrency: int
    job_soft_time_limit: int
    job_hard_time_limit: int
    max_audio_bytes: int
    max_audio_duration_seconds: int
    temp_root: Path
    media_core_internal_url: str
    ai_media_internal_secret: str | None
    input_fetch_timeout_seconds: float
    mock_processing_enabled: bool
    ai_async_backend: str = "celery"
    remote_ai_enabled: bool = False
    remote_ai_session_url: str | None = None
    remote_ai_session_key: str | None = None
    remote_ai_whisper_model: str = "medium"
    remote_ai_enable_demucs: bool = False
    remote_ai_language: str | None = None
    remote_ai_allow_loopback: bool = False
    remote_ai_timeout_seconds: float = 60.0
    remote_ai_poll_interval_seconds: float = 2.0
    remote_ai_max_wait_seconds: float = 1800.0


def load_settings() -> ServiceSettings:
    database_path = _env_path("AI_MEDIA_DATABASE_PATH", get_database_path())
    return ServiceSettings(
        service_root=get_service_root(),
        input_dir=_env_path("AI_MEDIA_INPUT_DIR", get_input_dir()),
        output_dir=_env_path("AI_MEDIA_OUTPUT_DIR", _env_path("OUTPUT_DIR", get_output_dir())),
        models_dir=_env_path("AI_MEDIA_MODELS_DIR", get_models_dir()),
        database_path=database_path,
        lyrics_db_path=_env_path("LYRICS_DB_PATH", database_path),
        redis_url=os.getenv("REDIS_URL", "redis://localhost:6379/0"),
        redis_host=os.getenv("REDIS_HOST", "localhost"),
        redis_port=_env_int("REDIS_PORT", 6379),
        redis_db=_env_int("REDIS_DB", 0),
        transcribe_profile=os.getenv("TRANSCRIBE_PROFILE", "quality"),
        enable_real_whisper=_env_bool("ENABLE_REAL_WHISPER", False),
        whisper_model=os.getenv("WHISPER_MODEL", "medium"),
        whisper_device=os.getenv("AI_DEVICE", os.getenv("WHISPER_DEVICE", "auto")),
        whisper_compute_type=os.getenv("WHISPER_COMPUTE_TYPE") or None,
        whisper_compute_type_fallback=os.getenv("WHISPER_COMPUTE_TYPE_FALLBACK", "int8"),
        whisper_profile=os.getenv("WHISPER_PROFILE", "lyrics_vad_off"),
        whisper_beam_size_fast=_env_int("WHISPER_BEAM_SIZE_FAST", 3),
        whisper_beam_size_quality=_env_int("WHISPER_BEAM_SIZE_QUALITY", 5),
        whisper_word_timestamps=_env_bool("WHISPER_WORD_TIMESTAMPS", True),
        whisper_condition_on_previous_text=_env_bool(
            "WHISPER_CONDITION_ON_PREVIOUS_TEXT",
            False,
        ),
        enable_demucs=_env_bool("ENABLE_DEMUCS", False),
        demucs_model=os.getenv("DEMUCS_MODEL", "htdemucs"),
        demucs_device=os.getenv("DEMUCS_DEVICE", "auto"),
        enable_id3_metadata=_env_bool("ENABLE_ID3_METADATA", False),
        enable_audio_fingerprint=_env_bool("ENABLE_AUDIO_FINGERPRINT", False),
        enable_lrclib=_env_bool("ENABLE_LRCLIB", True),
        enable_genius=_env_bool("ENABLE_GENIUS", False),
        enable_lyrics_async=_env_bool("ENABLE_LYRICS_ASYNC", False),
        lrclib_timeout_seconds=_env_float("LRCLIB_TIMEOUT_SECONDS", 10.0),
        genius_access_token=os.getenv("GENIUS_ACCESS_TOKEN") or None,
        subtitle_max_words_per_line=_env_int("SUBTITLE_MAX_WORDS_PER_LINE", 9),
        subtitle_target_words_min=_env_int("SUBTITLE_TARGET_WORDS_MIN", 4),
        subtitle_max_chars_per_line=_env_int("SUBTITLE_MAX_CHARS_PER_LINE", 42),
        subtitle_min_duration=_env_float("SUBTITLE_MIN_DURATION", 0.5),
        subtitle_gap_threshold=_env_float("SUBTITLE_GAP_THRESHOLD", 0.35),
        celery_broker_url=os.getenv(
            "CELERY_BROKER_URL",
            os.getenv("REDIS_URL", "redis://localhost:6379/0"),
        ),
        celery_result_backend=os.getenv(
            "CELERY_RESULT_BACKEND",
            os.getenv("REDIS_URL", "redis://localhost:6379/0"),
        ),
        worker_concurrency=_env_int("AI_WORKER_CONCURRENCY", 1),
        job_soft_time_limit=_env_int("AI_JOB_SOFT_TIME_LIMIT", 3300),
        job_hard_time_limit=_env_int("AI_JOB_HARD_TIME_LIMIT", 3600),
        max_audio_bytes=_env_int("AI_MAX_AUDIO_BYTES", 104_857_600),
        max_audio_duration_seconds=_env_int("AI_MAX_AUDIO_DURATION_SECONDS", 1800),
        temp_root=_env_path("AI_TEMP_ROOT", get_input_dir() / "jobs"),
        media_core_internal_url=os.getenv(
            "MEDIA_CORE_INTERNAL_URL",
            "http://localhost:4002",
        ),
        ai_media_internal_secret=os.getenv("AI_MEDIA_INTERNAL_SECRET") or None,
        input_fetch_timeout_seconds=_env_float("AI_INPUT_FETCH_TIMEOUT_SECONDS", 30.0),
        mock_processing_enabled=_env_bool("AI_MOCK_PROCESSING_ENABLED", False),
        ai_async_backend=(os.getenv("AI_ASYNC_BACKEND", "celery").strip().lower() or "celery"),
        remote_ai_enabled=_env_bool("REMOTE_AI_ENABLED", False),
        remote_ai_session_url=(os.getenv("REMOTE_AI_SESSION_URL") or "").strip() or None,
        remote_ai_session_key=(os.getenv("REMOTE_AI_SESSION_KEY") or "").strip() or None,
        remote_ai_whisper_model=(os.getenv("REMOTE_AI_WHISPER_MODEL", "medium").strip() or "medium"),
        remote_ai_enable_demucs=_env_bool("REMOTE_AI_ENABLE_DEMUCS", False),
        remote_ai_language=(os.getenv("REMOTE_AI_LANGUAGE") or "").strip() or None,
        remote_ai_allow_loopback=_env_bool("REMOTE_AI_ALLOW_LOOPBACK", False),
        remote_ai_timeout_seconds=_env_float("REMOTE_AI_TIMEOUT_SECONDS", 60.0),
        remote_ai_poll_interval_seconds=_env_float("REMOTE_AI_POLL_INTERVAL_SECONDS", 2.0),
        remote_ai_max_wait_seconds=_env_float("REMOTE_AI_MAX_WAIT_SECONDS", 1800.0),
    )
