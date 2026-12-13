"""Unified remote Kaggle/Colab Session API for K-Square AI lyrics transcription."""

from ai_lyric_system.remote_session.client import (
    RemoteSessionClient,
    RemoteSessionConnectionError,
    RemoteSessionError,
)
from ai_lyric_system.remote_session.config_store import (
    RemoteSessionConfigStore,
    RemoteSessionCredentials,
)
from ai_lyric_system.remote_session.contract import (
    ALLOWED_WHISPER_MODELS,
    CHUNK_BYTES,
    MAX_AUDIO_BYTES,
    MAX_RESULT_BYTES,
    PROTOCOL_VERSION,
    validate_job_id,
    validate_session_key,
    validate_session_url,
    validate_whisper_model,
)
from ai_lyric_system.remote_session.provider import RemoteSessionWhisperTimelineProvider

__all__ = [
    "ALLOWED_WHISPER_MODELS",
    "CHUNK_BYTES",
    "MAX_AUDIO_BYTES",
    "MAX_RESULT_BYTES",
    "PROTOCOL_VERSION",
    "RemoteSessionClient",
    "RemoteSessionConfigStore",
    "RemoteSessionConnectionError",
    "RemoteSessionCredentials",
    "RemoteSessionError",
    "RemoteSessionWhisperTimelineProvider",
    "validate_job_id",
    "validate_session_key",
    "validate_session_url",
    "validate_whisper_model",
]
