from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from ai_lyric_system.orchestration.lyrics_planner import LyricsPlanResult


JOB_STATUS_PROCESSING = "PROCESSING"
JOB_STATUS_COMPLETED = "COMPLETED"
JOB_STATUS_FAILED = "FAILED"


@dataclass
class LyricsJobRecord:
    task_id: str
    status: str
    progress: int
    current_stage: str
    route: str | None = None
    result: LyricsPlanResult | None = None
    error: str | None = None
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    updated_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())


class InMemoryLyricsJobStore:
    def __init__(self) -> None:
        self._jobs: dict[str, LyricsJobRecord] = {}

    def create_processing(self) -> LyricsJobRecord:
        record = LyricsJobRecord(
            task_id=uuid4().hex,
            status=JOB_STATUS_PROCESSING,
            progress=0,
            current_stage="task_created",
        )
        self._jobs[record.task_id] = record
        return record

    def complete(self, task_id: str, result: LyricsPlanResult) -> LyricsJobRecord:
        record = self._jobs[task_id]
        record.status = JOB_STATUS_COMPLETED
        record.progress = 100
        record.current_stage = "subtitle_done"
        record.route = result.selected_route.value
        record.result = result
        record.error = None
        record.updated_at = datetime.now(UTC).isoformat()
        return record

    def fail(self, task_id: str, error: str) -> LyricsJobRecord:
        record = self._jobs[task_id]
        record.status = JOB_STATUS_FAILED
        record.progress = 100
        record.current_stage = "task_failed"
        record.error = error
        record.updated_at = datetime.now(UTC).isoformat()
        return record

    def get(self, task_id: str) -> LyricsJobRecord | None:
        return self._jobs.get(task_id)

    def clear(self) -> None:
        self._jobs.clear()


def job_status_payload(record: LyricsJobRecord) -> dict[str, Any]:
    result = record.result
    selected_candidate = result.selected_candidate if result is not None else None
    confidence_score = (
        selected_candidate.confidence_score
        if selected_candidate is not None
        else None
    )
    return {
        "task_id": record.task_id,
        "status": record.status,
        "progress": record.progress,
        "current_stage": record.current_stage,
        "route": record.route,
        "confidence_score": confidence_score,
        "warnings": result.warnings if result is not None else [],
        "error": record.error,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }
