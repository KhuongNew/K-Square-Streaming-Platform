from __future__ import annotations

from typing import Any

from .celery_app import celery_app


@celery_app.task(bind=True, name="process_lyrics_job_task")
def process_lyrics_job_task(self: Any, payload: dict[str, Any]) -> dict[str, Any]:
    from ai_lyric_system.api_server.main_api import execute_lyrics_job_payload

    payload = dict(payload)
    payload.setdefault("task_id", self.request.id)
    return execute_lyrics_job_payload(payload)
