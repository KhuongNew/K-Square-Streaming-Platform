from __future__ import annotations

from celery import Celery

from ai_lyric_system.config.settings import load_settings


settings = load_settings()

celery_app = Celery(
    "ai_lyric_worker",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
    include=[
        "ai_lyric_system.ai_worker.tasks",
        "ai_lyric_system.ai_worker.lyrics_tasks",
    ]
)

celery_app.conf.update(
    worker_concurrency=settings.worker_concurrency,
    worker_max_tasks_per_child=5,
    worker_prefetch_multiplier=1,
    task_track_started=True,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    task_soft_time_limit=settings.job_soft_time_limit,
    task_time_limit=settings.job_hard_time_limit,
    broker_connection_retry_on_startup=True,
    result_expires=86_400,
)
