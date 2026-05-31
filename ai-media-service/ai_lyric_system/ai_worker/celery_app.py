from __future__ import annotations

import os

from celery import Celery


REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

celery_app = Celery(
    "ai_lyric_worker",
    broker=REDIS_URL,
    backend=REDIS_URL,
    include=[
        "ai_lyric_system.ai_worker.tasks",
        "ai_lyric_system.ai_worker.lyrics_tasks",
    ]
)

celery_app.conf.update(
    worker_concurrency=1,
    worker_max_tasks_per_child=5,
    task_track_started=True,
)
