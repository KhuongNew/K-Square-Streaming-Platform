from __future__ import annotations

import json
from dataclasses import asdict
from typing import Any

import redis
from redis.backoff import NoBackoff
from redis.retry import Retry

from ai_lyric_system.config.settings import ServiceSettings, load_settings
from ai_lyric_system.database.job_metadata import LyricsJobMetadata


class RedisJobStateStore:
    def __init__(
        self,
        client: Any | None = None,
        settings: ServiceSettings | None = None,
    ) -> None:
        settings = settings or load_settings()
        self.execution_lock_seconds = max(60, settings.job_hard_time_limit + 300)
        self.client = client or redis.Redis.from_url(
            settings.redis_url,
            decode_responses=True,
            socket_connect_timeout=0.25,
            socket_timeout=0.25,
            retry_on_timeout=False,
            retry=Retry(NoBackoff(), 0),
        )

    def save(self, metadata: LyricsJobMetadata) -> bool:
        try:
            self.client.set(
                self._key(metadata.task_id),
                json.dumps(asdict(metadata), ensure_ascii=False),
                ex=86_400,
            )
            return True
        except Exception:
            return False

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

    def claim_execution(self, task_id: str) -> str:
        state = self.get(task_id)
        if state is not None and state.get("status") == "COMPLETED":
            return "completed"
        try:
            claimed = self.client.set(
                self._execution_key(task_id),
                "1",
                nx=True,
                ex=self.execution_lock_seconds,
            )
        except Exception:
            return "unavailable"
        return "claimed" if claimed else "running"

    def release_execution(self, task_id: str) -> None:
        try:
            self.client.delete(self._execution_key(task_id))
        except Exception:
            pass

    @staticmethod
    def _key(task_id: str) -> str:
        return f"ai:lyrics:job:{task_id}"

    @staticmethod
    def _execution_key(task_id: str) -> str:
        return f"ai:lyrics:execution:{task_id}"
