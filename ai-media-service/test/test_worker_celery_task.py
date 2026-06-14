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
    records = {}

    def __init__(self, path):
        self.path = path

    def update_progress(self, task_id, **values):
        self.updates.append((task_id, values))
        metadata = self.records.get(task_id)
        if metadata is not None:
            from dataclasses import replace

            self.records[task_id] = replace(
                metadata,
                status=values["status"],
                progress=values["progress"],
                current_stage=values["stage"],
                error=values.get("error"),
                failure_code=values.get("failure_code"),
            )

    def get(self, task_id):
        return self.records.get(task_id)

    def save(self, metadata):
        self.records[metadata.task_id] = metadata


class FakeStateStore:
    saved = []

    def __init__(self, *args, **kwargs):
        pass

    def save(self, metadata):
        self.saved.append(metadata)
        return True


def test_celery_task_returns_deterministic_failure_without_retry(monkeypatch) -> None:
    monkeypatch.setattr(lyrics_tasks, "LyricsJobMetadataStore", FakeMetadataStore)
    monkeypatch.setattr(lyrics_tasks, "RedisJobStateStore", FakeStateStore)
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
    monkeypatch.setattr(lyrics_tasks, "RedisJobStateStore", FakeStateStore)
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


def test_celery_task_persists_invalid_execution_spec_failure(monkeypatch) -> None:
    FakeMetadataStore.updates.clear()
    FakeMetadataStore.records.clear()
    FakeStateStore.saved.clear()
    monkeypatch.setattr(lyrics_tasks, "LyricsJobMetadataStore", FakeMetadataStore)
    monkeypatch.setattr(lyrics_tasks, "RedisJobStateStore", FakeStateStore)

    result = lyrics_tasks.process_lyrics_job_task.run(
        {"task_id": "invalid-spec", "requested_outputs": "lrc"}
    )

    assert result["status"] == "FAILED"
    assert result["failure_code"] == "EXECUTION_SPEC_INVALID"
    assert FakeMetadataStore.updates[-1][1]["status"] == "FAILED"
    assert FakeStateStore.saved[-1].failure_code == "EXECUTION_SPEC_INVALID"
