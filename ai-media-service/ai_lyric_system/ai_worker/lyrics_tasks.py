from __future__ import annotations

from typing import Any

import redis
from redis.backoff import NoBackoff
from redis.retry import Retry

from ai_lyric_system.ai_worker.errors import AIJobError, TransientAIJobError
from ai_lyric_system.ai_worker.job_runner import run_lyrics_job
from ai_lyric_system.config.settings import load_settings
from ai_lyric_system.database.job_metadata import LyricsJobMetadata, LyricsJobMetadataStore
from ai_lyric_system.database.redis_job_state import RedisJobStateStore
from ai_lyric_system.progress.redis_emitter import RedisProgressEmitter

from .celery_app import celery_app


@celery_app.task(
    bind=True,
    name="ai_media.process_lyrics_job",
    max_retries=2,
    default_retry_delay=10,
)
def process_lyrics_job_task(self: Any, payload: dict[str, Any]) -> dict[str, Any]:
    payload = dict(payload) if isinstance(payload, dict) else {}
    payload.setdefault("task_id", self.request.id)
    settings = load_settings()
    publisher = redis.Redis.from_url(
        settings.redis_url,
        decode_responses=True,
        socket_connect_timeout=1,
        socket_timeout=1,
        retry_on_timeout=False,
        retry=Retry(NoBackoff(), 0),
    )
    emitter = RedisProgressEmitter(publisher)
    state_store = RedisJobStateStore(publisher, settings)
    metadata_store = LyricsJobMetadataStore(settings.database_path)
    redelivered = bool((self.request.delivery_info or {}).get("redelivered"))
    try:
        return run_lyrics_job(
            payload,
            settings=settings,
            metadata_store=metadata_store,
            publisher=emitter,
            state_store=state_store,
            allow_reclaim=redelivered or self.request.retries > 0,
        )
    except TransientAIJobError as exc:
        if self.request.retries >= self.max_retries:
            metadata_store.update_progress(
                payload["task_id"],
                status="FAILED",
                stage="task_failed",
                progress=99,
                error=exc.safe_message,
                failure_code=exc.code,
            )
            metadata = metadata_store.get(payload["task_id"])
            if metadata is not None:
                state_store.save(metadata)
            return {
                "task_id": payload["task_id"],
                "status": "FAILED",
                "progress": 99,
                "failure_code": exc.code,
                "error": exc.safe_message,
            }
        metadata_store.update_progress(
            payload["task_id"],
            status="QUEUED",
            stage="retry_pending",
            progress=5,
            error=exc.safe_message,
            failure_code=exc.code,
        )
        metadata = metadata_store.get(payload["task_id"])
        if metadata is not None:
            state_store.save(metadata)
        raise self.retry(exc=exc, countdown=min(60, 10 * (2 ** self.request.retries)))
    except AIJobError as exc:
        _persist_failure(
            metadata_store,
            state_store,
            payload["task_id"],
            exc,
        )
        return {
            "task_id": payload["task_id"],
            "status": "FAILED",
            "progress": 99,
            "failure_code": exc.code,
            "error": exc.safe_message,
        }


def _persist_failure(
    metadata_store: LyricsJobMetadataStore,
    state_store: RedisJobStateStore,
    task_id: str,
    error: AIJobError,
) -> None:
    if metadata_store.get(task_id) is None:
        metadata_store.save(LyricsJobMetadata(task_id=task_id, status="QUEUED"))
    metadata_store.update_progress(
        task_id,
        status="FAILED",
        stage="task_failed",
        progress=99,
        error=error.safe_message,
        failure_code=error.code,
    )
    metadata = metadata_store.get(task_id)
    if metadata is not None:
        state_store.save(metadata)
