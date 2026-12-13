from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
import threading
from typing import Any

from ai_lyric_system.config.settings import ServiceSettings, load_settings
from ai_lyric_system.remote_session.contract import (
    ALLOWED_WHISPER_MODELS,
    validate_session_key,
    validate_session_url,
    validate_whisper_model,
)


@dataclass(frozen=True)
class RemoteSessionCredentials:
    session_url: str
    session_key: str
    whisper_model: str
    enable_demucs: bool
    language: str | None
    allow_loopback: bool


def _utc_now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat()


class RemoteSessionConfigStore:
    """Thread-safe RAM-only holder for Kaggle/Colab Session API connection settings."""

    def __init__(self, settings: ServiceSettings | None = None) -> None:
        self._lock = threading.RLock()
        self._settings = settings or load_settings()
        self._session_url: str | None = None
        self._session_key: str | None = None
        self._whisper_model: str = self._safe_default_model(self._settings.remote_ai_whisper_model)
        self._enable_demucs: bool = bool(self._settings.remote_ai_enable_demucs)
        self._language: str | None = self._settings.remote_ai_language
        self._source: str = "none"
        self._updated_at: str | None = None
        self._last_health: dict[str, Any] | None = None
        self._cleared: bool = False
        self._allow_loopback: bool = bool(self._settings.remote_ai_allow_loopback)
        self._load_env_defaults()

    @staticmethod
    def _safe_default_model(model: str | None) -> str:
        if model and model.strip() in ALLOWED_WHISPER_MODELS:
            return model.strip()
        return "medium"

    def _load_env_defaults(self) -> None:
        env_url = self._settings.remote_ai_session_url
        env_key = self._settings.remote_ai_session_key
        if not env_url or not env_key:
            return
        try:
            valid_url = validate_session_url(
                env_url,
                allow_loopback=self._settings.remote_ai_allow_loopback,
            )
            valid_key = validate_session_key(env_key)
        except ValueError:
            return
        self._session_url = valid_url
        self._session_key = valid_key
        self._source = "env"
        self._updated_at = _utc_now_iso()

    def is_configured(self) -> bool:
        with self._lock:
            return bool(self._session_url and self._session_key)

    def get_credentials(self) -> RemoteSessionCredentials | None:
        with self._lock:
            if not self._session_url or not self._session_key:
                return None
            return RemoteSessionCredentials(
                session_url=self._session_url,
                session_key=self._session_key,
                whisper_model=self._whisper_model,
                enable_demucs=self._enable_demucs,
                language=self._language,
                allow_loopback=self._allow_loopback,
            )

    def update(
        self,
        *,
        session_url: str | None = None,
        session_key: str | None = None,
        whisper_model: str | None = None,
        enable_demucs: bool | None = None,
        language: str | None = None,
        allow_loopback: bool | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            allow_lb = (
                bool(self._settings.remote_ai_allow_loopback)
                if allow_loopback is None
                else bool(allow_loopback)
            )
            next_url = self._session_url
            if session_url is not None:
                next_url = validate_session_url(session_url, allow_loopback=allow_lb)

            next_key = self._session_key
            if session_key is not None and session_key.strip() != "":
                next_key = validate_session_key(session_key)

            if not next_url:
                raise ValueError("Session URL is required")
            if not next_key:
                raise ValueError("Session key is required")

            next_model = self._whisper_model
            if whisper_model is not None and whisper_model.strip() != "":
                next_model = validate_whisper_model(whisper_model)

            next_demucs = self._enable_demucs if enable_demucs is None else bool(enable_demucs)
            next_language = self._language
            if language is not None:
                cleaned_lang = language.strip()
                next_language = cleaned_lang or None

            url_changed = next_url != self._session_url or next_key != self._session_key
            self._session_url = next_url
            self._session_key = next_key
            self._whisper_model = next_model
            self._enable_demucs = next_demucs
            self._language = next_language
            self._source = "runtime"
            self._cleared = False
            self._allow_loopback = allow_lb
            self._updated_at = _utc_now_iso()
            if url_changed:
                self._last_health = None

            return self.public_status()

    def clear(self) -> dict[str, Any]:
        with self._lock:
            self._session_url = None
            self._session_key = None
            self._source = "none"
            self._cleared = True
            self._updated_at = _utc_now_iso()
            self._last_health = None
            return self.public_status()

    def record_health(self, health_result: dict[str, Any]) -> None:
        with self._lock:
            self._last_health = {
                **dict(health_result),
                "checked_at": _utc_now_iso(),
            }

    def public_status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "configured": bool(self._session_url and self._session_key),
                "session_url": self._session_url,
                "has_key": bool(self._session_key),
                "source": self._source,
                "whisper_model": self._whisper_model,
                "enable_demucs": self._enable_demucs,
                "language": self._language,
                "updated_at": self._updated_at,
                "last_health": dict(self._last_health) if self._last_health else None,
            }
