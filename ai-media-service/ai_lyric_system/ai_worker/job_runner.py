from __future__ import annotations

import gc
import logging
from dataclasses import replace
from datetime import UTC, datetime
from typing import Any, Callable

from ai_lyric_system.ai_worker.audio_validation import validate_audio_input
from ai_lyric_system.ai_worker.errors import AIJobError
from ai_lyric_system.ai_worker.execution_spec import LyricsExecutionSpec
from ai_lyric_system.ai_worker.input_acquisition import MediaInputAcquirer
from ai_lyric_system.config.settings import ServiceSettings, load_settings
from ai_lyric_system.database.job_metadata import LyricsJobMetadata, LyricsJobMetadataStore
from ai_lyric_system.database.redis_job_state import RedisJobStateStore
from ai_lyric_system.progress.durable_emitter import DurableProgressEmitter
from ai_lyric_system.progress.events import ProgressEvent, ProgressStage
from ai_lyric_system.storage.output_storage import OutputStorage


logger = logging.getLogger(__name__)
ExecuteJob = Callable[..., dict[str, Any]]


def run_lyrics_job(
    payload: dict[str, Any],
    *,
    settings: ServiceSettings | None = None,
    metadata_store: LyricsJobMetadataStore | None = None,
    acquirer: MediaInputAcquirer | None = None,
    execute_job: ExecuteJob | None = None,
    publisher: Any | None = None,
    state_store: RedisJobStateStore | None = None,
    allow_reclaim: bool = False,
    job_store: Any | None = None,
    storage: OutputStorage | None = None,
    preview_store: Any | None = None,
    timeline_provider: Any | None = None,
) -> dict[str, Any]:
    from ai_lyric_system.api_server.main_api import execute_lyrics_job_payload

    settings = settings or load_settings()
    metadata_store = metadata_store or LyricsJobMetadataStore(settings.database_path)
    acquirer = acquirer or MediaInputAcquirer(settings)
    execute_job = execute_job or execute_lyrics_job_payload
    spec = LyricsExecutionSpec.from_payload(payload)
    payload = spec.as_payload()
    task_id = spec.task_id

    shared_claim = "unavailable"
    if state_store is not None and hasattr(state_store, "claim_execution"):
        shared_claim = state_store.claim_execution(task_id)
        if shared_claim == "completed":
            return _state_payload(state_store.get(task_id))
        if shared_claim == "running":
            return _state_payload(state_store.get(task_id))

    if metadata_store.get(task_id) is None:
        shared_state = state_store.get(task_id) if state_store is not None else None
        metadata_store.save(_initial_metadata(spec, shared_state))

    claim = metadata_store.claim_for_execution(task_id, allow_reclaim=allow_reclaim)
    if claim == "completed":
        metadata = metadata_store.get(task_id)
        _release_shared_claim(state_store, task_id, shared_claim)
        return _metadata_payload(metadata)
    if claim == "running":
        metadata = metadata_store.get(task_id)
        _release_shared_claim(state_store, task_id, shared_claim)
        return _metadata_payload(metadata)
    if claim == "missing":
        raise AIJobError("JOB_NOT_FOUND", "AI job metadata was not found")

    emitter = DurableProgressEmitter(metadata_store, publisher, state_store)
    acquired = None
    try:
        emitter.emit(
            ProgressEvent(
                task_id=task_id,
                stage="fetching_input",
                progress=3,
                message="Acquiring media input",
            )
        )
        acquired = acquirer.acquire(payload)
        emitter.emit(
            ProgressEvent(
                task_id=task_id,
                stage=ProgressStage.AUDIO_PROBE_STARTED,
                progress=10,
                message="Probing audio",
            )
        )
        probe = validate_audio_input(acquired.path, settings)
        emitter.emit(
            ProgressEvent(
                task_id=task_id,
                stage=ProgressStage.AUDIO_PROBE_DONE,
                progress=15,
                message="Audio probe completed",
                data={"duration_seconds": probe.duration_seconds, "codec": probe.codec},
            )
        )
        worker_payload = {
            **payload,
            "audio_path": str(acquired.path),
            "cleanup_audio": False,
        }
        if settings.mock_processing_enabled:
            return _run_contract_smoke(
                worker_payload,
                duration_seconds=float(probe.duration_seconds),
                settings=settings,
                metadata_store=metadata_store,
                emitter=emitter,
                state_store=state_store,
            )
        execute_kwargs: dict[str, Any] = {
            "metadata_store": metadata_store,
            "progress_emitter": emitter,
        }
        if job_store is not None:
            execute_kwargs["job_store"] = job_store
        if storage is not None:
            execute_kwargs["storage"] = storage
        if preview_store is not None:
            execute_kwargs["preview_store"] = preview_store
        if timeline_provider is not None:
            execute_kwargs["timeline_provider"] = timeline_provider
        result = execute_job(worker_payload, **execute_kwargs)
        return result
    except AIJobError as exc:
        metadata_store.update_progress(
            task_id,
            status="FAILED",
            stage=ProgressStage.TASK_FAILED.value,
            progress=99,
            error=exc.safe_message,
            failure_code=exc.code,
        )
        emitter.emit(
            ProgressEvent(
                task_id=task_id,
                stage=ProgressStage.TASK_FAILED,
                progress=99,
                message=exc.safe_message,
                data={"failure_code": exc.code},
            )
        )
        raise
    finally:
        if acquired is not None and acquired.temporary:
            acquired.path.unlink(missing_ok=True)
        _release_shared_claim(state_store, task_id, shared_claim)
        _release_gpu_memory()


def _metadata_payload(metadata: Any) -> dict[str, Any]:
    if metadata is None:
        raise AIJobError("JOB_NOT_FOUND", "AI job metadata was not found")
    return {
        "task_id": metadata.task_id,
        "status": metadata.status,
        "progress": metadata.progress,
        "current_stage": metadata.current_stage,
        "route": metadata.selected_route,
        "output_files": metadata.output_files,
        "error": metadata.error,
        "failure_code": metadata.failure_code,
    }


def _state_payload(state: dict[str, Any] | None) -> dict[str, Any]:
    if not state:
        return {
            "status": "PROCESSING",
            "progress": 1,
            "current_stage": "started",
        }
    return {
        "task_id": state.get("task_id"),
        "status": state.get("status"),
        "progress": state.get("progress", 0),
        "current_stage": state.get("current_stage"),
        "route": state.get("selected_route"),
        "output_files": state.get("output_files") or {},
        "error": state.get("error"),
        "failure_code": state.get("failure_code"),
    }


def _initial_metadata(
    spec: LyricsExecutionSpec,
    shared_state: dict[str, Any] | None,
) -> LyricsJobMetadata:
    values = shared_state or {}
    allowed_fields = LyricsJobMetadata.__dataclass_fields__
    compatible = {
        key: value
        for key, value in values.items()
        if key in allowed_fields
    }
    compatible.update(
        task_id=spec.task_id,
        status=str(values.get("status") or "QUEUED"),
        title=values.get("title") or spec.title,
        artist=values.get("artist") or spec.artist,
        cache_hit=bool(values.get("cache_hit", spec.cache_hit)),
    )
    return LyricsJobMetadata(**compatible)


def _release_shared_claim(
    state_store: RedisJobStateStore | None,
    task_id: str,
    claim: str,
) -> None:
    if (
        state_store is not None
        and claim == "claimed"
        and hasattr(state_store, "release_execution")
    ):
        state_store.release_execution(task_id)


def _release_gpu_memory() -> None:
    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        logger.debug("CUDA cache cleanup skipped", exc_info=True)


def _run_contract_smoke(
    payload: dict[str, Any],
    *,
    duration_seconds: float,
    settings: ServiceSettings,
    metadata_store: LyricsJobMetadataStore,
    emitter: DurableProgressEmitter,
    state_store: RedisJobStateStore | None,
) -> dict[str, Any]:
    task_id = str(payload["task_id"])
    requested = {
        value.strip().lower()
        for value in str(payload.get("requested_outputs") or "lrc,srt,vtt,json").split(",")
        if value.strip()
    }
    cue_end = max(0.5, min(duration_seconds, 2.0))
    srt_end = _format_timestamp(cue_end, separator=",")
    vtt_end = _format_timestamp(cue_end, separator=".")
    outputs = {
        "lrc": "[00:00.00]K-Square contract smoke\n",
        "srt": f"1\n00:00:00,000 --> {srt_end}\nK-Square contract smoke\n",
        "vtt": f"WEBVTT\n\n00:00:00.000 --> {vtt_end}\nK-Square contract smoke\n",
        "json": {
            "segments": [
                {"start": 0.0, "end": cue_end, "text": "K-Square contract smoke"}
            ]
        },
    }
    emitter.emit(ProgressEvent(task_id, ProgressStage.WHISPER_STARTED, 45))
    emitter.emit(ProgressEvent(task_id, ProgressStage.WHISPER_DONE, 80))
    emitter.emit(ProgressEvent(task_id, ProgressStage.FORMATTING_STARTED, 90))
    stored = OutputStorage(settings.output_dir).persist_job_outputs(
        task_id=task_id,
        outputs={key: value for key, value in outputs.items() if key in requested},
    )
    metadata = metadata_store.get(task_id)
    if metadata is None:
        raise AIJobError("JOB_NOT_FOUND", "AI job metadata was not found")
    completed_at = datetime.now(UTC).isoformat()
    metadata = replace(
        metadata,
        status="COMPLETED",
        progress=100,
        current_stage=ProgressStage.SUBTITLE_DONE.value,
        selected_route="AI_ONLY",
        duration_seconds=duration_seconds,
        output_files=stored.files,
        error=None,
        failure_code=None,
        updated_at=completed_at,
        completed_at=completed_at,
    )
    metadata_store.save(metadata)
    if state_store is not None:
        state_store.save(metadata)
    emitter.emit(ProgressEvent(task_id, ProgressStage.SUBTITLE_DONE, 100))
    return {
        "task_id": task_id,
        "status": "COMPLETED",
        "progress": 100,
        "current_stage": ProgressStage.SUBTITLE_DONE.value,
        "route": "AI_ONLY",
        "output_files": stored.files,
        "artifacts_available": bool(stored.files),
        "output_status": "AVAILABLE" if stored.files else "NOT_GENERATED",
        "output_warning": None,
    }


def _format_timestamp(value: float, *, separator: str) -> str:
    milliseconds = int(round(max(0.0, value) * 1000))
    hours, remainder = divmod(milliseconds, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    seconds, millis = divmod(remainder, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}{separator}{millis:03d}"
