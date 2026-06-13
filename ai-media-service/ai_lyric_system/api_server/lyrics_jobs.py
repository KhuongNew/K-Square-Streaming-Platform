from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from ai_lyric_system.orchestration.lyrics_planner import LyricsPlanResult
from ai_lyric_system.storage.output_storage import StoredOutputFiles


JOB_STATUS_QUEUED = "QUEUED"
JOB_STATUS_STARTED = "STARTED"
JOB_STATUS_PROCESSING = "PROCESSING"
JOB_STATUS_COMPLETED = "COMPLETED"
JOB_STATUS_FAILED = "FAILED"


def output_contract_payload(
    *,
    status: str,
    output_files: dict[str, str],
    warnings: list[str] | None = None,
    error: str | None = None,
) -> dict[str, Any]:
    artifacts_available = bool(output_files)
    output_warning = None

    if artifacts_available:
        output_status = "AVAILABLE"
    elif status == JOB_STATUS_FAILED:
        output_status = "FAILED"
        output_warning = error or "Lyrics job failed before output artifacts were created"
    elif status == "COMPLETED":
        output_status = "NOT_GENERATED"
        if warnings:
            output_warning = warnings[-1]
        else:
            output_warning = "Lyrics job completed without generated output artifacts"
    else:
        output_status = "PENDING"

    return {
        "artifacts_available": artifacts_available,
        "output_status": output_status,
        "output_warning": output_warning,
    }


@dataclass
class LyricsJobRecord:
    task_id: str
    status: str
    progress: int
    current_stage: str
    route: str | None = None
    result: LyricsPlanResult | None = None
    output_files: dict[str, str] = field(default_factory=dict)
    quality_report_path: str | None = None
    title: str | None = None
    artist: str | None = None
    query_source: str | None = None
    query_confidence: float | None = None
    audio_sha256: str | None = None
    request_signature: str | None = None
    cache_hit: bool = False
    source_task_id: str | None = None
    error: str | None = None
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    updated_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())


class InMemoryLyricsJobStore:
    def __init__(self) -> None:
        self._jobs: dict[str, LyricsJobRecord] = {}

    def create_processing(self, *, queued: bool = False) -> LyricsJobRecord:
        record = LyricsJobRecord(
            task_id=uuid4().hex,
            status=JOB_STATUS_QUEUED if queued else JOB_STATUS_PROCESSING,
            progress=0,
            current_stage="queued" if queued else "task_created",
        )
        self._jobs[record.task_id] = record
        return record

    def complete(
        self,
        task_id: str,
        result: LyricsPlanResult,
        stored_outputs: StoredOutputFiles | None = None,
    ) -> LyricsJobRecord:
        record = self._jobs[task_id]
        record.status = JOB_STATUS_COMPLETED
        record.progress = 100
        record.current_stage = "subtitle_done"
        record.route = result.selected_route.value
        record.result = result
        record.output_files = stored_outputs.files if stored_outputs is not None else {}
        record.quality_report_path = (
            stored_outputs.quality_report_path if stored_outputs is not None else None
        )
        record.error = None
        record.updated_at = datetime.now(UTC).isoformat()
        return record

    def fail(self, task_id: str, error: str) -> LyricsJobRecord:
        record = self._jobs[task_id]
        record.status = JOB_STATUS_FAILED
        record.progress = min(record.progress, 99)
        record.current_stage = "task_failed"
        record.error = error
        record.output_files = {}
        record.quality_report_path = None
        record.updated_at = datetime.now(UTC).isoformat()
        return record

    def complete_from_cache(
        self,
        task_id: str,
        *,
        source_task_id: str,
        route: str | None,
        output_files: dict[str, str],
        quality_report_path: str | None = None,
    ) -> LyricsJobRecord:
        record = self._jobs[task_id]
        record.status = JOB_STATUS_COMPLETED
        record.progress = 100
        record.current_stage = "cache_hit"
        record.route = route
        record.output_files = dict(output_files)
        record.quality_report_path = quality_report_path
        record.cache_hit = True
        record.source_task_id = source_task_id
        record.error = None
        record.updated_at = datetime.now(UTC).isoformat()
        return record

    def get(self, task_id: str) -> LyricsJobRecord | None:
        return self._jobs.get(task_id)

    def clear(self) -> None:
        self._jobs.clear()


def job_status_payload(record: LyricsJobRecord) -> dict[str, Any]:
    result = record.result
    warnings = result.warnings if result is not None else []
    alignment_warnings = (result.alignment_warnings or []) if result is not None else []
    output_warnings = [*warnings, *alignment_warnings]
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
        "warnings": warnings,
        "output_files": record.output_files,
        **output_contract_payload(
            status=record.status,
            output_files=record.output_files,
            warnings=output_warnings,
            error=record.error,
        ),
        "quality_report_path": record.quality_report_path,
        "cache_hit": record.cache_hit,
        "source_task_id": record.source_task_id,
        "low_confidence": result.low_confidence if result is not None else False,
        "alignment_warnings": alignment_warnings,
        "selected_input_source": result.selected_input_source if result is not None else None,
        "selected_profile": result.selected_profile if result is not None else None,
        "selection_confidence": result.selection_confidence if result is not None else None,
        "selection_reason": result.selection_reason if result is not None else None,
        "error": record.error,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }
