from __future__ import annotations

import sys
from pathlib import Path

from celery.exceptions import Retry


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.ai_worker.errors import (  # noqa: E402
    AIJobError,
    TransientAIJobError,
)
from ai_lyric_system.ai_worker import lyrics_tasks  # noqa: E402


class FakeMetadataStore:
    updates = []

    def __init__(self, path):
        self.path = path

    def update_progress(self, task_id, **values):
        self.updates.append((task_id, values))

    def get(self, task_id):
        return None


def test_celery_task_returns_deterministic_failure_without_retry(monkeypatch) -> None:
    monkeypatch.setattr(lyrics_tasks, "LyricsJobMetadataStore", FakeMetadataStore)
    monkeypatch.setattr(
        lyrics_tasks,
        "run_lyrics_job",
        lambda *args, **kwargs: (_ for _ in ()).throw(
            AIJobError("UNSUPPORTED_AUDIO", "Audio is unsupported")
        ),
    )

    result = lyrics_tasks.process_lyrics_job_task.run({"task_id": "deterministic"})

    assert result["status"] == "FAILED"
    assert result["failure_code"] == "UNSUPPORTED_AUDIO"


def test_celery_task_retries_transient_failure(monkeypatch) -> None:
    monkeypatch.setattr(lyrics_tasks, "LyricsJobMetadataStore", FakeMetadataStore)
    monkeypatch.setattr(
        lyrics_tasks,
        "run_lyrics_job",
        lambda *args, **kwargs: (_ for _ in ()).throw(
            TransientAIJobError("INPUT_SOURCE_UNAVAILABLE", "Media Core unavailable")
        ),
    )

    monkeypatch.setattr(
        lyrics_tasks.process_lyrics_job_task,
        "retry",
        lambda **kwargs: (_ for _ in ()).throw(Retry("retry requested")),
    )
    try:
        lyrics_tasks.process_lyrics_job_task.run({"task_id": "transient"})
    except Retry:
        pass
    else:
        raise AssertionError("transient failure must request a Celery retry")

    assert FakeMetadataStore.updates[-1][1]["status"] == "QUEUED"
