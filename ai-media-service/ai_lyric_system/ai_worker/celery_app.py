from __future__ import annotations

from celery import Celery


celery_app = Celery(
    "ai_lyric_worker",
    broker="redis://localhost:6379/0",
    backend="redis://localhost:6379/0",
    include=["ai_lyric_system.ai_worker.tasks"]
)

celery_app.conf.update(
    worker_concurrency=1,
    worker_max_tasks_per_child=5,
    task_track_started=True,
)
