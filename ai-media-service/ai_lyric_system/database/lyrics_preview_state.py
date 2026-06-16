from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

from ai_lyric_system.config.settings import ServiceSettings, load_settings


MAX_PREVIEW_LINES = 500
MAX_PREVIEW_TEXT_LENGTH = 2000
PREVIEW_TTL_SECONDS = 86_400


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


class LyricsPreviewStateStore:
    def __init__(
        self,
        client: Any | None = None,
        settings: ServiceSettings | None = None,
    ) -> None:
        settings = settings or load_settings()
        self.client = client or self._create_client(settings)

    @staticmethod
    def _create_client(settings: ServiceSettings) -> Any:
        import redis
        from redis.backoff import NoBackoff
        from redis.retry import Retry

        return redis.Redis.from_url(
            settings.redis_url,
            decode_responses=True,
            socket_connect_timeout=0.25,
            socket_timeout=0.25,
            retry_on_timeout=False,
            retry=Retry(NoBackoff(), 0),
        )

    def get(self, task_id: str) -> dict[str, Any] | None:
        try:
            raw = self.client.get(self._key(task_id))
        except Exception:
            return None
        if not raw:
            return None
        try:
            value = json.loads(raw)
        except (TypeError, json.JSONDecodeError):
            return None
        return value if isinstance(value, dict) else None

    def save_lines(self, task_id: str, lines: list[dict[str, Any]]) -> dict[str, Any] | None:
        current = self.get(task_id) or {}
        normalized = _normalize_lines(lines)
        current_lines = current.get("lines") if isinstance(current.get("lines"), list) else []
        if current_lines == normalized:
            return current

        snapshot = {
            "task_id": task_id,
            "preview_revision": int(current.get("preview_revision") or 0) + 1,
            "lines": normalized,
            "updated_at": _utc_now_iso(),
        }
        try:
            self.client.set(
                self._key(task_id),
                json.dumps(snapshot, ensure_ascii=False),
                ex=PREVIEW_TTL_SECONDS,
            )
        except Exception:
            return None
        return snapshot

    @staticmethod
    def empty(task_id: str) -> dict[str, Any]:
        return {
            "task_id": task_id,
            "preview_revision": 0,
            "lines": [],
            "updated_at": None,
        }

    @staticmethod
    def _key(task_id: str) -> str:
        return f"ai:lyrics:preview:{task_id}"


def _normalize_lines(lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    seen: set[int] = set()
    for fallback_index, raw in enumerate(lines[:MAX_PREVIEW_LINES]):
        if not isinstance(raw, dict):
            continue
        try:
            index = int(raw.get("index", fallback_index))
            start_ms = int(raw["startMs"])
            end_ms = int(raw["endMs"])
        except (KeyError, TypeError, ValueError):
            continue
        text = str(raw.get("text") or "").strip()
        if index < 0 or start_ms < 0 or end_ms <= start_ms or not text:
            continue
        if index in seen:
            continue
        seen.add(index)
        normalized.append(
            {
                "index": index,
                "startMs": start_ms,
                "endMs": end_ms,
                "text": text[:MAX_PREVIEW_TEXT_LENGTH],
            }
        )
    return sorted(normalized, key=lambda line: (line["index"], line["startMs"]))
