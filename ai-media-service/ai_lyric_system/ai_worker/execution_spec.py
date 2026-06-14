from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ai_lyric_system.ai_worker.errors import AIJobError


SPEC_VERSION = 1
SUPPORTED_OUTPUTS = frozenset({"lrc", "srt", "vtt", "json"})


@dataclass(frozen=True)
class LyricsExecutionSpec:
    task_id: str
    requested_outputs: str
    profile: str
    title: str | None
    artist: str | None
    input_source: dict[str, Any] | None
    audio_path: str | None
    cleanup_audio: bool
    cache_hit: bool

    @classmethod
    def from_payload(cls, payload: Any) -> "LyricsExecutionSpec":
        if not isinstance(payload, dict):
            raise _invalid("Celery execution specification must be an object")
        version = payload.get("execution_spec_version", SPEC_VERSION)
        if version != SPEC_VERSION:
            raise _invalid("Celery execution specification version is unsupported")

        task_id = str(payload.get("task_id") or "").strip()
        if not task_id or len(task_id) > 128:
            raise _invalid("Celery execution specification task id is invalid")

        requested = payload.get("requested_outputs") or "lrc,srt,vtt,json"
        if isinstance(requested, (list, tuple)):
            values = [str(value).strip().lower() for value in requested]
        elif isinstance(requested, str):
            values = [value.strip().lower() for value in requested.split(",")]
        else:
            raise _invalid("Requested output formats are invalid")
        values = list(dict.fromkeys(value for value in values if value))
        if not values or any(value not in SUPPORTED_OUTPUTS for value in values):
            raise _invalid("Requested output formats are invalid")

        input_source = payload.get("input_source")
        audio_path = payload.get("audio_path")
        if input_source is not None:
            if not isinstance(input_source, dict) or input_source.get("type") != "media_core":
                raise _invalid("Media input source is invalid")
            try:
                file_id = int(input_source.get("file_id"))
            except (TypeError, ValueError) as exc:
                raise _invalid("Media file identifier is invalid") from exc
            if file_id <= 0:
                raise _invalid("Media file identifier is invalid")
            input_source = {"type": "media_core", "file_id": file_id}
            if audio_path:
                raise _invalid("Execution specification contains multiple audio sources")
        elif not isinstance(audio_path, str) or not audio_path.strip():
            raise _invalid("Execution specification does not contain an audio source")

        profile = str(payload.get("profile") or "quality").strip()
        if not profile or len(profile) > 64:
            raise _invalid("Processing profile is invalid")

        return cls(
            task_id=task_id,
            requested_outputs=",".join(values),
            profile=profile,
            title=_optional_text(payload.get("title"), 500),
            artist=_optional_text(payload.get("artist"), 500),
            input_source=input_source,
            audio_path=audio_path.strip() if isinstance(audio_path, str) else None,
            cleanup_audio=bool(payload.get("cleanup_audio")),
            cache_hit=bool(payload.get("cache_hit")),
        )

    def as_payload(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "execution_spec_version": SPEC_VERSION,
            "task_id": self.task_id,
            "requested_outputs": self.requested_outputs,
            "profile": self.profile,
            "title": self.title,
            "artist": self.artist,
            "cleanup_audio": self.cleanup_audio,
            "cache_hit": self.cache_hit,
        }
        if self.input_source is not None:
            payload["input_source"] = dict(self.input_source)
        else:
            payload["audio_path"] = self.audio_path
        return payload


def _optional_text(value: Any, max_length: int) -> str | None:
    if value is None:
        return None
    normalized = str(value).strip()
    if not normalized:
        return None
    if len(normalized) > max_length:
        raise _invalid("Execution specification text field is too long")
    return normalized


def _invalid(message: str) -> AIJobError:
    return AIJobError("EXECUTION_SPEC_INVALID", message)
