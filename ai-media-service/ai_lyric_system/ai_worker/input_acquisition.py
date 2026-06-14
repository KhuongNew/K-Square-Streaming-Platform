from __future__ import annotations

import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from uuid import uuid4

from ai_lyric_system.ai_worker.errors import AIJobError, TransientAIJobError
from ai_lyric_system.config.settings import ServiceSettings, load_settings


CHUNK_SIZE = 1024 * 1024


@dataclass(frozen=True)
class AcquiredInput:
    path: Path
    temporary: bool
    source_type: str


class MediaInputAcquirer:
    def __init__(self, settings: ServiceSettings | None = None) -> None:
        self.settings = settings or load_settings()

    def acquire(self, payload: dict[str, Any]) -> AcquiredInput:
        source = payload.get("input_source")
        if isinstance(source, dict) and source.get("type") == "media_core":
            return self._download_media_core(source)

        audio_path = payload.get("audio_path")
        if audio_path:
            return self._resolve_staged_path(
                str(audio_path),
                cleanup=bool(payload.get("cleanup_audio")),
            )

        raise AIJobError("INPUT_NOT_FOUND", "AI job does not contain an audio source")

    def _download_media_core(self, source: dict[str, Any]) -> AcquiredInput:
        try:
            file_id = int(source["file_id"])
        except (KeyError, TypeError, ValueError) as exc:
            raise AIJobError("INPUT_NOT_FOUND", "Media file identifier is invalid") from exc
        if file_id <= 0:
            raise AIJobError("INPUT_NOT_FOUND", "Media file identifier is invalid")

        base_url = self.settings.media_core_internal_url.rstrip("/")
        if not base_url or not self.settings.ai_media_internal_secret:
            raise AIJobError(
                "INPUT_SOURCE_CONFIG_ERROR",
                "Media Core input handoff is not configured",
            )

        self.settings.temp_root.mkdir(parents=True, exist_ok=True)
        destination = (self.settings.temp_root / f"{uuid4().hex}.audio").resolve()
        destination.relative_to(self.settings.temp_root.resolve())
        request = urllib.request.Request(
            f"{base_url}/internal/media/files/{file_id}/ai-source",
            headers={"x-ai-media-secret": self.settings.ai_media_internal_secret},
            method="GET",
        )

        try:
            with urllib.request.urlopen(
                request,
                timeout=self.settings.input_fetch_timeout_seconds,
            ) as response:
                content_length = response.headers.get("Content-Length")
                if content_length:
                    try:
                        declared_size = int(content_length)
                    except ValueError:
                        declared_size = None
                    if (
                        declared_size is not None
                        and declared_size > self.settings.max_audio_bytes
                    ):
                        raise AIJobError(
                            "AUDIO_TOO_LARGE",
                            "Audio exceeds the configured size limit",
                        )
                self._copy_limited(response, destination)
        except AIJobError:
            destination.unlink(missing_ok=True)
            raise
        except urllib.error.HTTPError as exc:
            destination.unlink(missing_ok=True)
            if exc.code == 404:
                raise AIJobError("INPUT_NOT_FOUND", "Media audio source was not found") from exc
            if exc.code in {401, 403}:
                raise AIJobError(
                    "INPUT_SOURCE_UNAUTHORIZED",
                    "Media audio source authorization failed",
                ) from exc
            if exc.code >= 500:
                raise TransientAIJobError(
                    "INPUT_SOURCE_UNAVAILABLE",
                    "Media Core is temporarily unavailable",
                ) from exc
            raise AIJobError(
                "INPUT_FETCH_FAILED",
                "Media audio source request was rejected",
            ) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            destination.unlink(missing_ok=True)
            raise TransientAIJobError(
                "INPUT_SOURCE_UNAVAILABLE",
                "Media Core is temporarily unavailable",
            ) from exc

        return AcquiredInput(path=destination, temporary=True, source_type="media_core")

    def _copy_limited(self, source: Any, destination: Path) -> None:
        total = 0
        with destination.open("wb") as output:
            while True:
                chunk = source.read(CHUNK_SIZE)
                if not chunk:
                    break
                total += len(chunk)
                if total > self.settings.max_audio_bytes:
                    raise AIJobError(
                        "AUDIO_TOO_LARGE",
                        "Audio exceeds the configured size limit",
                    )
                output.write(chunk)
        if total <= 0:
            destination.unlink(missing_ok=True)
            raise AIJobError("UNSUPPORTED_AUDIO", "Audio source is empty")

    def _resolve_staged_path(self, value: str, *, cleanup: bool) -> AcquiredInput:
        candidate = Path(value).expanduser().resolve()
        allowed_roots = [
            self.settings.input_dir.resolve(),
            self.settings.temp_root.resolve(),
        ]
        if not any(_is_within(candidate, root) for root in allowed_roots):
            raise AIJobError(
                "INPUT_PATH_NOT_ALLOWED",
                "Audio path is outside the managed AI input directories",
            )
        if not candidate.is_file():
            raise AIJobError("INPUT_NOT_FOUND", "Audio source was not found")
        if candidate.stat().st_size > self.settings.max_audio_bytes:
            raise AIJobError("AUDIO_TOO_LARGE", "Audio exceeds the configured size limit")
        return AcquiredInput(
            path=candidate,
            temporary=cleanup,
            source_type="staged",
        )


def _is_within(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False
