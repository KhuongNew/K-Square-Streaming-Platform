from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
import hmac
import json
import logging
import os
import shutil
from dataclasses import replace
from pathlib import Path
from typing import Any
from uuid import uuid4

from celery.result import AsyncResult
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    Header,
    HTTPException,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
import redis.asyncio as aioredis

from ai_lyric_system.ai_worker.celery_app import celery_app
from ai_lyric_system.ai_worker.errors import AIJobError, TransientAIJobError
from ai_lyric_system.ai_worker.input_acquisition import MediaInputAcquirer
from ai_lyric_system.ai_worker.tasks import process_audio_task
from ai_lyric_system.api_server.lyrics_jobs import (
    InMemoryLyricsJobStore,
    JOB_STATUS_FAILED,
    JOB_STATUS_PROCESSING,
    LyricsJobRecord,
    job_status_payload,
    output_contract_payload,
)
from ai_lyric_system.api_server.schemas import TaskResponse, TranscribeConfig
from ai_lyric_system.alignment.external_lyrics_alignment import (
    ExternalLyricsAlignmentRequest,
    ExternalLyricsAlignmentService,
)
from ai_lyric_system.config.settings import load_settings
from ai_lyric_system.core.paths import resolve_service_path
from ai_lyric_system.database.hasher import generate_audio_hash, generate_config_hash
from ai_lyric_system.database.hasher import generate_audio_sha256, generate_stable_config_hash
from ai_lyric_system.database.job_metadata import (
    LyricsJobMetadata,
    LyricsJobMetadataStore,
)
from ai_lyric_system.database.local_cache import get_cached_lyrics
from ai_lyric_system.database.lyrics_preview_state import LyricsPreviewStateStore
from ai_lyric_system.hardware.device_manager import (
    build_runtime_config,
    recommend_model,
    resolve_model_name,
)
from ai_lyric_system.lyrics.filename_query import FilenameQueryPolicy, QueryPolicyDecision
from ai_lyric_system.orchestration.lyrics_planner import (
    EmptyLyricsProvider,
    LyricsCandidateReport,
    LyricsPlanRequest,
    LyricsPlanResult,
    LyricsPlanningService,
    SUPPORTED_OUTPUTS,
)
from ai_lyric_system.lyrics.route_decision import RouteType
from ai_lyric_system.orchestration.ai_only_transcription import (
    AIOnlyTranscriptionRequest,
    AIOnlyTranscriptionService,
)
from ai_lyric_system.orchestration.lyrics_runtime_services import (
    TimelineProviderContext,
    WhisperTimelineProvider,
)
from ai_lyric_system.orchestration.whisper_runtime_factory import (
    build_faster_whisper_transcribe_func,
    build_whisper_runtime_config_from_settings,
    build_whisper_timeline_provider,
)
from ai_lyric_system.orchestration.demucs_whisper_provider import (
    DemucsWhisperTimelineProvider,
)
from ai_lyric_system.database.redis_job_state import RedisJobStateStore
from ai_lyric_system.orchestration.whisper_runtime_selection import (
    WhisperRuntimeSelectionService,
    WhisperTimelineCandidate,
)
from ai_lyric_system.progress.events import ProgressEvent, ProgressStage
from ai_lyric_system.preview.lyrics_preview import lines_from_subtitle_lines
from ai_lyric_system.remote_session import (
    RemoteSessionClient,
    RemoteSessionConfigStore,
    RemoteSessionError,
    RemoteSessionWhisperTimelineProvider,
)
from ai_lyric_system.smart_mood import SmartMoodError, SmartMoodRuntime
from ai_lyric_system.storage.output_storage import OutputStorage


logger = logging.getLogger(__name__)
app = FastAPI(title="AI Lyric System API")
lyrics_job_store = InMemoryLyricsJobStore()
filename_query_policy = FilenameQueryPolicy()
output_storage = OutputStorage()
job_metadata_store = LyricsJobMetadataStore()
redis_job_state_store = RedisJobStateStore()
lyrics_preview_state_store = LyricsPreviewStateStore()
external_alignment_service = ExternalLyricsAlignmentService()
whisper_runtime_selection_service = WhisperRuntimeSelectionService()
ai_only_transcription_service = AIOnlyTranscriptionService()
remote_session_store = RemoteSessionConfigStore(load_settings())
smart_mood_runtime = SmartMoodRuntime()
_inprocess_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="ksquare-ai-lyrics")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

INPUT_DIR = load_settings().input_dir
INPUT_DIR.mkdir(parents=True, exist_ok=True)


class RemoteSessionUpdatePayload(BaseModel):
    session_url: str | None = None
    session_key: str | None = None
    whisper_model: str | None = None
    enable_demucs: bool | None = None
    language: str | None = None


class RemoteSessionTestPayload(BaseModel):
    session_url: str | None = None
    session_key: str | None = None


@app.get("/api/ai-media/health")
async def health_check() -> dict[str, Any]:
    settings = load_settings()
    return {
        "status": "ok",
        "service": "ai-media-service",
        "async_backend": settings.ai_async_backend,
        "remote_session_configured": remote_session_store.is_configured(),
    }


def get_lyrics_planning_service() -> LyricsPlanningService:
    return LyricsPlanningService()


def get_no_network_lyrics_planning_service() -> LyricsPlanningService:
    return LyricsPlanningService(provider=EmptyLyricsProvider())


def get_filename_query_policy() -> FilenameQueryPolicy:
    return filename_query_policy


def get_lyrics_job_store() -> InMemoryLyricsJobStore:
    return lyrics_job_store


def get_output_storage() -> OutputStorage:
    return output_storage


def get_job_metadata_store() -> LyricsJobMetadataStore:
    return job_metadata_store


def get_redis_job_state_store() -> RedisJobStateStore:
    return redis_job_state_store


def get_lyrics_preview_state_store() -> LyricsPreviewStateStore:
    return lyrics_preview_state_store


def require_internal_ai_secret(
    x_ai_media_secret: str | None = Header(default=None),
) -> None:
    configured = load_settings().ai_media_internal_secret
    if not configured or not x_ai_media_secret or not hmac.compare_digest(
        x_ai_media_secret,
        configured,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized",
        )


def get_whisper_timeline_provider() -> WhisperTimelineProvider:
    settings = load_settings()
    if settings.remote_ai_enabled or remote_session_store.is_configured():
        return RemoteSessionWhisperTimelineProvider(
            remote_session_store,
            settings=settings,
        )
    provider = build_whisper_timeline_provider(
        build_whisper_runtime_config_from_settings(settings),
        engine_builder=build_faster_whisper_transcribe_func,
    )
    if settings.enable_demucs:
        return DemucsWhisperTimelineProvider(
            provider,
            temp_root=settings.temp_root,
            model=settings.demucs_model,
            device=settings.demucs_device,
        )
    return provider


def get_remote_session_store() -> RemoteSessionConfigStore:
    return remote_session_store


def get_lyrics_async_backend() -> str:
    return load_settings().ai_async_backend


def get_external_lyrics_alignment_service() -> ExternalLyricsAlignmentService:
    return external_alignment_service


def get_whisper_runtime_selection_service() -> WhisperRuntimeSelectionService:
    return whisper_runtime_selection_service


def get_ai_only_transcription_service() -> AIOnlyTranscriptionService:
    return ai_only_transcription_service


def get_whisper_timeline_candidates() -> list[WhisperTimelineCandidate]:
    return []


def get_lyrics_progress_emitter() -> Any | None:
    return None


def get_lyrics_async_enabled() -> bool:
    return load_settings().enable_lyrics_async


def get_lyrics_celery_task() -> Any:
    from ai_lyric_system.ai_worker.lyrics_tasks import process_lyrics_job_task

    return process_lyrics_job_task


def _emit_progress(
    emitter: Any | None,
    *,
    task_id: str,
    stage: ProgressStage | str,
    progress: int = 0,
    message: str | None = None,
    data: dict[str, Any] | None = None,
) -> None:
    if emitter is None:
        return
    try:
        emitter.emit(
            ProgressEvent(
                task_id=task_id,
                stage=stage,
                progress=progress,
                message=message,
                data=data or {},
            )
        )
    except Exception:
        logger.debug("Ignoring lyrics progress emitter failure for task %s", task_id, exc_info=True)


def _save_preview_lines(
    preview_store: LyricsPreviewStateStore | None,
    task_id: str,
    lines: list[Any],
) -> None:
    if preview_store is None or not lines:
        return
    try:
        preview_store.save_lines(task_id, lines_from_subtitle_lines(lines))
    except Exception:
        logger.debug("Ignoring lyrics preview update failure for task %s", task_id, exc_info=True)


def _small_progress_data(
    *,
    route: str | None = None,
    cache_hit: bool | None = None,
    output_keys: list[str] | None = None,
    low_confidence: bool | None = None,
    warning_count: int | None = None,
    selected_format_count: int | None = None,
    selected_input_source: str | None = None,
    selected_profile: str | None = None,
    selection_confidence: str | None = None,
) -> dict[str, Any]:
    data: dict[str, Any] = {}
    if route is not None:
        data["route"] = route
    if cache_hit is not None:
        data["cache_hit"] = cache_hit
    if output_keys is not None:
        data["output_keys"] = sorted(output_keys)
    if low_confidence is not None:
        data["low_confidence"] = low_confidence
    if warning_count is not None:
        data["warning_count"] = warning_count
    if selected_format_count is not None:
        data["selected_format_count"] = selected_format_count
    if selected_input_source is not None:
        data["selected_input_source"] = selected_input_source
    if selected_profile is not None:
        data["selected_profile"] = selected_profile
    if selection_confidence is not None:
        data["selection_confidence"] = selection_confidence
    return data


def _parse_requested_outputs(value: str | None) -> list[str] | None:
    if value is None:
        return None
    return [item.strip().lower() for item in value.split(",") if item.strip()]


def _normalized_requested_outputs(value: str | None) -> list[str]:
    parsed = _parse_requested_outputs(value)
    if not parsed:
        return sorted(SUPPORTED_OUTPUTS)
    return sorted({item for item in parsed if item in SUPPORTED_OUTPUTS})


def _normalize_signature_text(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = " ".join(value.split()).casefold()
    return normalized or None


def _build_job_request_signature(
    *,
    requested_outputs: str | None,
    profile: str,
    query_decision: QueryPolicyDecision,
) -> str:
    payload = {
        "artist": _normalize_signature_text(query_decision.artist),
        "planner_version": "lyrics_planner_v1",
        "profile": _normalize_signature_text(profile) or "quality",
        "query_confidence": round(float(query_decision.confidence or 0.0), 4),
        "query_source": query_decision.source,
        "requested_outputs": _normalized_requested_outputs(requested_outputs),
        "title": _normalize_signature_text(query_decision.title),
    }
    return generate_stable_config_hash(payload, algorithm="sha256")


def _select_planner_for_query(
    *,
    decision: QueryPolicyDecision,
    planner: LyricsPlanningService,
    no_network_planner: LyricsPlanningService,
) -> LyricsPlanningService:
    if decision.allow_provider_lookup:
        return planner
    return no_network_planner


def _candidate_report_to_dict(candidate: LyricsCandidateReport | None) -> dict[str, Any] | None:
    if candidate is None:
        return None
    return {
        "provider_name": candidate.provider_name,
        "source_id": candidate.source_id,
        "title": candidate.title,
        "artist": candidate.artist,
        "duration_seconds": candidate.duration_seconds,
        "has_synced_lyrics": candidate.has_synced_lyrics,
        "has_plain_lyrics": candidate.has_plain_lyrics,
        "confidence_score": candidate.confidence_score,
        "duration_delta": candidate.duration_delta,
    }


def _plan_result_to_dict(result: LyricsPlanResult) -> dict[str, Any]:
    return {
        "audio_sha256": result.audio_sha256,
        "duration_seconds": result.duration_seconds,
        "selected_route": result.selected_route.value,
        "selected_candidate": _candidate_report_to_dict(result.selected_candidate),
        "candidates": [_candidate_report_to_dict(candidate) for candidate in result.candidates],
        "confidence_report": [
            {
                "provider_name": score.candidate.provider_name,
                "source_id": score.candidate.source_id,
                "title": score.candidate.title,
                "artist": score.candidate.artist,
                "duration_score": score.duration_score,
                "title_score": score.title_score,
                "artist_score": score.artist_score,
                "lyrics_source_score": score.lyrics_source_score,
                "final_confidence": score.final_confidence,
                "duration_delta": score.duration_delta,
            }
            for score in result.confidence_report
        ],
        "outputs": result.outputs,
        "warnings": result.warnings,
        "low_confidence": result.low_confidence,
        "alignment_warnings": result.alignment_warnings or [],
        "selected_input_source": result.selected_input_source,
        "selected_profile": result.selected_profile,
        "selection_confidence": result.selection_confidence,
        "selection_reason": result.selection_reason,
    }


def _confidence_report_to_dict(result: LyricsPlanResult | None) -> list[dict[str, Any]]:
    if result is None:
        return []
    return [
        {
            "provider_name": score.candidate.provider_name,
            "source_id": score.candidate.source_id,
            "title": score.candidate.title,
            "artist": score.candidate.artist,
            "duration_score": score.duration_score,
            "title_score": score.title_score,
            "artist_score": score.artist_score,
            "lyrics_source_score": score.lyrics_source_score,
            "final_confidence": score.final_confidence,
            "duration_delta": score.duration_delta,
        }
        for score in result.confidence_report
    ]


def _metadata_from_record(record: LyricsJobRecord) -> LyricsJobMetadata:
    result = record.result
    completed_at = record.updated_at if record.status in {"COMPLETED", "FAILED"} else None
    return LyricsJobMetadata(
        task_id=record.task_id,
        status=record.status,
        progress=record.progress,
        current_stage=record.current_stage,
        selected_route=record.route,
        audio_sha256=record.audio_sha256 or (result.audio_sha256 if result is not None else None),
        duration_seconds=result.duration_seconds if result is not None else None,
        title=record.title,
        artist=record.artist,
        query_source=record.query_source,
        query_confidence=record.query_confidence,
        request_signature=record.request_signature,
        cache_hit=record.cache_hit,
        source_task_id=record.source_task_id,
        selected_candidate=_candidate_report_to_dict(result.selected_candidate)
        if result is not None
        else None,
        confidence_report=_confidence_report_to_dict(result),
        output_files=record.output_files,
        quality_report_path=record.quality_report_path,
        warnings=result.warnings if result is not None else [],
        error=record.error,
        created_at=record.created_at,
        updated_at=record.updated_at,
        completed_at=completed_at,
    )


def _metadata_from_cache_hit(
    *,
    record: LyricsJobRecord,
    source_metadata: LyricsJobMetadata,
) -> LyricsJobMetadata:
    return LyricsJobMetadata(
        task_id=record.task_id,
        status=record.status,
        progress=record.progress,
        current_stage=record.current_stage,
        selected_route=source_metadata.selected_route,
        audio_sha256=record.audio_sha256 or source_metadata.audio_sha256,
        duration_seconds=source_metadata.duration_seconds,
        title=record.title,
        artist=record.artist,
        query_source=record.query_source,
        query_confidence=record.query_confidence,
        request_signature=record.request_signature,
        cache_hit=True,
        source_task_id=record.source_task_id,
        selected_candidate=source_metadata.selected_candidate,
        confidence_report=source_metadata.confidence_report,
        output_files=record.output_files,
        quality_report_path=record.quality_report_path,
        warnings=source_metadata.warnings,
        error=None,
        created_at=record.created_at,
        updated_at=record.updated_at,
        completed_at=record.updated_at,
    )


def _metadata_from_redis_state(
    state: dict[str, Any],
    metadata_store: LyricsJobMetadataStore,
) -> LyricsJobMetadata:
    allowed_fields = LyricsJobMetadata.__dataclass_fields__
    metadata = LyricsJobMetadata(
        **{
            key: value
            for key, value in state.items()
            if key in allowed_fields
        }
    )
    metadata_store.save(metadata)
    return metadata


def _status_payload_from_metadata(metadata: LyricsJobMetadata) -> dict[str, Any]:
    confidence_score = None
    if metadata.selected_candidate is not None:
        confidence_score = metadata.selected_candidate.get("confidence_score")
    return {
        "task_id": metadata.task_id,
        "status": metadata.status,
        "progress": metadata.progress,
        "current_stage": metadata.current_stage,
        "route": metadata.selected_route,
        "confidence_score": confidence_score,
        "warnings": metadata.warnings,
        "output_files": metadata.output_files,
        **output_contract_payload(
            status=metadata.status,
            output_files=metadata.output_files,
            warnings=metadata.warnings,
            error=metadata.error,
        ),
        "quality_report_path": metadata.quality_report_path,
        "cache_hit": metadata.cache_hit,
        "source_task_id": metadata.source_task_id,
        "low_confidence": False,
        "alignment_warnings": [],
        "selected_input_source": None,
        "selected_profile": None,
        "selection_confidence": None,
        "selection_reason": None,
        "error": metadata.error,
        "failure_code": metadata.failure_code,
        "started_at": metadata.started_at,
        "completed_at": metadata.completed_at,
        "attempt_count": metadata.attempt_count,
        "created_at": metadata.created_at,
        "updated_at": metadata.updated_at,
    }


def _result_payload_from_metadata(metadata: LyricsJobMetadata) -> dict[str, Any]:
    return {
        "task_id": metadata.task_id,
        "status": metadata.status,
        "audio_sha256": metadata.audio_sha256,
        "duration_seconds": metadata.duration_seconds,
        "selected_route": metadata.selected_route,
        "selected_candidate": metadata.selected_candidate,
        "candidates": [],
        "confidence_report": metadata.confidence_report,
        "outputs": {},
        "warnings": metadata.warnings,
        "output_files": metadata.output_files,
        **output_contract_payload(
            status=metadata.status,
            output_files=metadata.output_files,
            warnings=metadata.warnings,
            error=metadata.error,
        ),
        "quality_report_path": metadata.quality_report_path,
        "cache_hit": metadata.cache_hit,
        "source_task_id": metadata.source_task_id,
        "low_confidence": False,
        "alignment_warnings": [],
        "selected_input_source": None,
        "selected_profile": None,
        "selection_confidence": None,
        "selection_reason": None,
        "failure_code": metadata.failure_code,
        "started_at": metadata.started_at,
        "completed_at": metadata.completed_at,
    }


def _cached_output_files_are_safe(
    *,
    metadata: LyricsJobMetadata,
    storage: OutputStorage,
    requested_outputs: str | None,
) -> bool:
    required_outputs = _normalized_requested_outputs(requested_outputs)
    if not metadata.output_files:
        return False
    if not all(output_name in metadata.output_files for output_name in required_outputs):
        return False

    base_output_dir = storage.base_output_dir.resolve()
    base_parent = base_output_dir.parent.resolve()
    for output_name in required_outputs:
        relative_path = metadata.output_files.get(output_name)
        if not relative_path:
            return False
        try:
            output_path = (base_parent / relative_path).resolve()
            output_path.relative_to(base_output_dir)
        except (OSError, ValueError):
            return False
        if not output_path.is_file():
            return False
    return True


def _apply_external_alignment_if_available(
    *,
    result: LyricsPlanResult,
    audio_path: Path,
    task_id: str,
    requested_outputs: str | None,
    profile: str,
    title: str | None,
    artist: str | None,
    timeline_provider: WhisperTimelineProvider,
    alignment_service: ExternalLyricsAlignmentService,
    runtime_selection_service: WhisperRuntimeSelectionService | None = None,
    timeline_candidates: list[WhisperTimelineCandidate] | None = None,
    progress_emitter: Any | None = None,
    preview_store: LyricsPreviewStateStore | None = None,
) -> LyricsPlanResult:
    if result.selected_route != RouteType.ALIGN_EXTERNAL_LYRICS:
        return result

    warnings = list(result.warnings)
    alignment_warnings = list(result.alignment_warnings or [])
    if not result.selected_lyrics_text:
        warning = "ALIGN_EXTERNAL_LYRICS selected but no external lyrics text is available"
        warnings.append(warning)
        alignment_warnings.append(warning)
        return replace(
            result,
            warnings=warnings,
            alignment_warnings=alignment_warnings,
            low_confidence=True,
        )

    if timeline_candidates:
        _emit_progress(
            progress_emitter,
            task_id=task_id,
            stage="source_selection_started",
            progress=57,
            message="Selecting Whisper input source",
            data=_small_progress_data(route=result.selected_route.value),
        )
        selection_service = runtime_selection_service or WhisperRuntimeSelectionService(
            alignment_service=alignment_service
        )
        selection = selection_service.select(
            timeline_candidates,
            lyrics_text=result.selected_lyrics_text,
        )
        warnings.extend(selection.warnings)
        selection_warning = (
            "Whisper runtime selection "
            f"{selection.recommendation}: {selection.reason}"
        )
        warnings.append(selection_warning)
        alignment_warnings.extend(selection.warnings)
        alignment_warnings.append(selection_warning)
        if selection.selected_timeline is None:
            _emit_progress(
                progress_emitter,
                task_id=task_id,
                stage="source_selection_inconclusive",
                progress=60,
                message="Whisper input source selection did not select a timeline",
                data=_small_progress_data(
                    route=result.selected_route.value,
                    selected_input_source=selection.selected_input_source,
                    selected_profile=selection.selected_profile,
                    selection_confidence=selection.confidence,
                ),
            )
            return replace(
                result,
                warnings=warnings,
                alignment_warnings=alignment_warnings,
                low_confidence=True,
                selected_input_source=selection.selected_input_source,
                selected_profile=selection.selected_profile,
                selection_confidence=selection.confidence,
                selection_reason=selection.reason,
            )
        _emit_progress(
            progress_emitter,
            task_id=task_id,
            stage="source_selection_done",
            progress=60,
            message="Whisper input source selected",
            data=_small_progress_data(
                route=result.selected_route.value,
                selected_input_source=selection.selected_input_source,
                selected_profile=selection.selected_profile,
                selection_confidence=selection.confidence,
            ),
        )
        timeline = selection.selected_timeline
        selection_metadata = {
            "selected_input_source": selection.selected_input_source,
            "selected_profile": selection.selected_profile,
            "selection_confidence": selection.confidence,
            "selection_reason": selection.reason,
        }
    else:
        context = TimelineProviderContext(
            requested_outputs=_parse_requested_outputs(requested_outputs),
            profile=profile,
            title=title,
            artist=artist,
            warnings=[],
        )
        timeline = timeline_provider.get_timeline(
            audio_path,
            task_id=task_id,
            context=context,
        )
        warnings.extend(context.warnings)
        alignment_warnings.extend(context.warnings)
        if timeline is None:
            return replace(
                result,
                warnings=warnings,
                alignment_warnings=alignment_warnings,
                low_confidence=True,
            )
        selection_metadata = {}

    alignment_result = alignment_service.align(
        ExternalLyricsAlignmentRequest(
            lyrics_text=result.selected_lyrics_text,
            whisper_timeline=timeline,
            requested_outputs=_parse_requested_outputs(requested_outputs),
            audio_duration=result.duration_seconds,
        )
    )
    _save_preview_lines(preview_store, task_id, alignment_result.lines)
    warnings.extend(alignment_result.warnings)
    alignment_warnings.extend(alignment_result.warnings)
    return replace(
        result,
        outputs=alignment_result.outputs,
        warnings=warnings,
        alignment_warnings=alignment_warnings,
        low_confidence=alignment_result.low_confidence,
        **selection_metadata,
    )


def _apply_ai_only_transcription_if_available(
    *,
    result: LyricsPlanResult,
    audio_path: Path,
    task_id: str,
    requested_outputs: str | None,
    profile: str,
    title: str | None,
    artist: str | None,
    timeline_provider: WhisperTimelineProvider,
    ai_only_service: AIOnlyTranscriptionService,
    runtime_selection_service: WhisperRuntimeSelectionService | None = None,
    timeline_candidates: list[WhisperTimelineCandidate] | None = None,
    progress_emitter: Any | None = None,
    preview_store: LyricsPreviewStateStore | None = None,
) -> LyricsPlanResult:
    if result.selected_route != RouteType.AI_ONLY:
        return result

    warnings = list(result.warnings)
    alignment_warnings = list(result.alignment_warnings or [])
    selection_metadata: dict[str, str | None] = {}
    if timeline_candidates:
        _emit_progress(
            progress_emitter,
            task_id=task_id,
            stage="source_selection_started",
            progress=57,
            message="Selecting Whisper input source",
            data=_small_progress_data(route=result.selected_route.value),
        )
        selection_service = runtime_selection_service or WhisperRuntimeSelectionService()
        selection = selection_service.select(timeline_candidates, lyrics_text=None)
        warnings.extend(selection.warnings)
        selection_warning = (
            "Whisper runtime selection "
            f"{selection.recommendation}: {selection.reason}"
        )
        warnings.append(selection_warning)
        alignment_warnings.extend(selection.warnings)
        alignment_warnings.append(selection_warning)
        selection_metadata = {
            "selected_input_source": selection.selected_input_source,
            "selected_profile": selection.selected_profile,
            "selection_confidence": selection.confidence,
            "selection_reason": selection.reason,
        }
        if selection.selected_timeline is None:
            _emit_progress(
                progress_emitter,
                task_id=task_id,
                stage="source_selection_inconclusive",
                progress=60,
                message="Whisper input source selection did not select a timeline",
                data=_small_progress_data(
                    route=result.selected_route.value,
                    selected_input_source=selection.selected_input_source,
                    selected_profile=selection.selected_profile,
                    selection_confidence=selection.confidence,
                ),
            )
            return replace(
                result,
                warnings=warnings,
                alignment_warnings=alignment_warnings,
                low_confidence=True,
                **selection_metadata,
            )
        _emit_progress(
            progress_emitter,
            task_id=task_id,
            stage="source_selection_done",
            progress=60,
            message="Whisper input source selected",
            data=_small_progress_data(
                route=result.selected_route.value,
                selected_input_source=selection.selected_input_source,
                selected_profile=selection.selected_profile,
                selection_confidence=selection.confidence,
            ),
        )
        timeline = selection.selected_timeline
    else:
        context = TimelineProviderContext(
            requested_outputs=_parse_requested_outputs(requested_outputs),
            profile=profile,
            title=title,
            artist=artist,
            warnings=[],
        )
        try:
            timeline = timeline_provider.get_timeline(
                audio_path,
                task_id=task_id,
                context=context,
            )
        except Exception as exc:
            if isinstance(exc, AIJobError):
                raise
            if load_settings().enable_real_whisper:
                raise AIJobError(
                    "TRANSCRIPTION_FAILED",
                    "Whisper transcription failed",
                ) from exc
            context.warnings.append(f"AI_ONLY timeline provider failed: {exc}")
            timeline = None
        warnings.extend(context.warnings)
        alignment_warnings.extend(context.warnings)
        if timeline is None:
            return replace(
                result,
                warnings=warnings,
                alignment_warnings=alignment_warnings,
                low_confidence=True,
            )

    ai_result = ai_only_service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=timeline,
            requested_outputs=_parse_requested_outputs(requested_outputs),
            audio_duration=result.duration_seconds,
        )
    )
    _save_preview_lines(preview_store, task_id, ai_result.lines)
    warnings.extend(ai_result.warnings)
    alignment_warnings.extend(ai_result.warnings)
    return replace(
        result,
        outputs=ai_result.outputs,
        warnings=warnings,
        alignment_warnings=alignment_warnings,
        low_confidence=ai_result.low_confidence,
        **selection_metadata,
    )


@app.post("/api/ai-media/lyrics/plan")
async def plan_lyrics(
    file: UploadFile | None = File(default=None),
    audio_path: str | None = Form(default=None),
    title: str | None = Form(default=None),
    artist: str | None = Form(default=None),
    requested_outputs: str | None = Form(default=None),
    profile: str = Form(default="quality"),
    cache_hit: bool = Form(default=False),
    planner: LyricsPlanningService = Depends(get_lyrics_planning_service),
    no_network_planner: LyricsPlanningService = Depends(get_no_network_lyrics_planning_service),
    query_policy: FilenameQueryPolicy = Depends(get_filename_query_policy),
) -> dict[str, Any]:
    temp_file_path: Path | None = None
    resolved_audio_path: Path | None = None

    try:
        if file is not None:
            safe_filename = Path(file.filename or "upload.bin").name
            temp_file_path = INPUT_DIR / f"{uuid4().hex}_{safe_filename}"
            with temp_file_path.open("wb") as output_file:
                shutil.copyfileobj(file.file, output_file)
            resolved_audio_path = temp_file_path
        elif audio_path:
            resolved_audio_path = resolve_service_path(audio_path)
            if not resolved_audio_path.exists() or not resolved_audio_path.is_file():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="audio_path does not exist or is not a file",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Provide either file upload or audio_path",
            )

        query_decision = query_policy.resolve(
            title=title,
            artist=artist,
            audio_path=resolved_audio_path,
        )
        selected_planner = _select_planner_for_query(
            decision=query_decision,
            planner=planner,
            no_network_planner=no_network_planner,
        )
        result = selected_planner.plan(
            LyricsPlanRequest(
                audio_path=resolved_audio_path,
                title=query_decision.title,
                artist=query_decision.artist,
                requested_outputs=_parse_requested_outputs(requested_outputs),
                profile=profile,
                cache_hit=cache_hit,
                query_source=query_decision.source,
                query_confidence=query_decision.confidence,
            )
        )
        return _plan_result_to_dict(result)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Lyrics planning failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Lyrics planning failed: {exc}",
        ) from exc
    finally:
        if file is not None:
            await file.close()
        if temp_file_path is not None:
            try:
                if temp_file_path.exists():
                    temp_file_path.unlink()
            except Exception:
                logger.warning("Khong the xoa file tam planning %s", temp_file_path, exc_info=True)


def _resolve_planning_audio_path(
    *,
    file: UploadFile | None,
    audio_path: str | None,
    allow_external_path: bool = True,
) -> tuple[Path, Path | None]:
    if file is not None:
        safe_filename = Path(file.filename or "upload.bin").name
        temp_file_path = INPUT_DIR / f"{uuid4().hex}_{safe_filename}"
        with temp_file_path.open("wb") as output_file:
            shutil.copyfileobj(file.file, output_file)
        return temp_file_path, temp_file_path

    if audio_path:
        resolved_audio_path = resolve_service_path(audio_path)
        if not allow_external_path:
            try:
                resolved_audio_path.relative_to(INPUT_DIR.resolve())
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="audio_path is outside the managed AI input directory",
                ) from exc
        if not resolved_audio_path.exists() or not resolved_audio_path.is_file():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="audio_path does not exist or is not a file",
            )
        return resolved_audio_path, None

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Provide either file upload or audio_path",
    )


def _job_not_found(task_id: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"Lyrics job not found: {task_id}",
    )


SUPPORTED_OUTPUT_DOWNLOADS = {
    "srt": "application/x-subrip",
    "vtt": "text/vtt",
    "lrc": "text/plain; charset=utf-8",
    "json": "application/json",
}


def _output_files_for_task(
    *,
    task_id: str,
    job_store: InMemoryLyricsJobStore,
    metadata_store: LyricsJobMetadataStore,
    redis_state_store: RedisJobStateStore | None = None,
) -> dict[str, str] | None:
    if redis_state_store is not None:
        redis_state = redis_state_store.get(task_id)
        if redis_state is not None:
            output_files = redis_state.get("output_files")
            if isinstance(output_files, dict):
                return output_files

    metadata = metadata_store.get(task_id)
    if metadata is not None and metadata.output_files:
        return metadata.output_files

    record = job_store.get(task_id)
    if record is not None:
        return record.output_files

    if metadata is not None:
        return metadata.output_files
    return None


def _resolve_safe_output_file(
    *,
    stored_path: str,
    storage: OutputStorage,
) -> Path | None:
    try:
        path = Path(stored_path)
        if path.is_absolute():
            return None
        base_output_dir = storage.base_output_dir.resolve()
        candidate = (base_output_dir.parent / path).resolve()
        candidate.relative_to(base_output_dir)
    except (OSError, ValueError):
        return None
    if not candidate.is_file():
        return None
    return candidate


def _build_async_lyrics_payload(
    *,
    task_id: str,
    audio_path: Path,
    cleanup_audio: bool,
    title: str | None,
    artist: str | None,
    requested_outputs: str | None,
    profile: str,
    cache_hit: bool,
) -> dict[str, Any]:
    return {
        "task_id": task_id,
        "audio_path": str(audio_path),
        "cleanup_audio": cleanup_audio,
        "title": title,
        "artist": artist,
        "requested_outputs": requested_outputs,
        "profile": profile,
        "cache_hit": cache_hit,
    }


def execute_lyrics_job_payload(
    payload: dict[str, Any],
    *,
    planner: LyricsPlanningService | None = None,
    no_network_planner: LyricsPlanningService | None = None,
    query_policy: FilenameQueryPolicy | None = None,
    job_store: InMemoryLyricsJobStore | None = None,
    storage: OutputStorage | None = None,
    metadata_store: LyricsJobMetadataStore | None = None,
    timeline_provider: WhisperTimelineProvider | None = None,
    alignment_service: ExternalLyricsAlignmentService | None = None,
    runtime_selection_service: WhisperRuntimeSelectionService | None = None,
    ai_only_service: AIOnlyTranscriptionService | None = None,
    timeline_candidates: list[WhisperTimelineCandidate] | None = None,
    progress_emitter: Any | None = None,
    preview_store: LyricsPreviewStateStore | None = None,
) -> dict[str, Any]:
    task_id = str(payload["task_id"])
    audio_path = Path(str(payload["audio_path"])).resolve()
    requested_outputs = payload.get("requested_outputs")
    profile = str(payload.get("profile") or "quality")
    record = LyricsJobRecord(
        task_id=task_id,
        status=JOB_STATUS_PROCESSING,
        progress=0,
        current_stage="task_created",
    )
    store = job_store or InMemoryLyricsJobStore()
    store._jobs[task_id] = record
    planner = planner or get_lyrics_planning_service()
    no_network_planner = no_network_planner or get_no_network_lyrics_planning_service()
    query_policy = query_policy or get_filename_query_policy()
    storage = storage or get_output_storage()
    metadata_store = metadata_store or get_job_metadata_store()
    timeline_provider = timeline_provider or get_whisper_timeline_provider()
    alignment_service = alignment_service or get_external_lyrics_alignment_service()
    runtime_selection_service = runtime_selection_service or get_whisper_runtime_selection_service()
    ai_only_service = ai_only_service or get_ai_only_transcription_service()
    timeline_candidates = timeline_candidates or []
    preview_store = preview_store or get_lyrics_preview_state_store()

    _emit_progress(
        progress_emitter,
        task_id=record.task_id,
        stage=ProgressStage.TASK_CREATED,
        progress=0,
        message="Lyrics job created",
    )

    try:
        if not audio_path.is_file():
            raise FileNotFoundError("audio_path does not exist or is not a file")

        query_decision = query_policy.resolve(
            title=payload.get("title"),
            artist=payload.get("artist"),
            audio_path=audio_path,
        )
        record.title = query_decision.title
        record.artist = query_decision.artist
        record.query_source = query_decision.source
        record.query_confidence = query_decision.confidence
        record.audio_sha256 = generate_audio_sha256(audio_path)
        record.request_signature = _build_job_request_signature(
            requested_outputs=requested_outputs,
            profile=profile,
            query_decision=query_decision,
        )
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.CACHE_CHECK_STARTED,
            progress=5,
            message="Checking lyrics job metadata cache",
        )
        cached_metadata = metadata_store.find_completed_by_signature(
            audio_sha256=record.audio_sha256,
            request_signature=record.request_signature,
        )
        if cached_metadata is not None and _cached_output_files_are_safe(
            metadata=cached_metadata,
            storage=storage,
            requested_outputs=requested_outputs,
        ):
            record = store.complete_from_cache(
                record.task_id,
                source_task_id=cached_metadata.source_task_id or cached_metadata.task_id,
                route=cached_metadata.selected_route,
                output_files=cached_metadata.output_files,
                quality_report_path=cached_metadata.quality_report_path,
            )
            metadata_store.save(_metadata_from_cache_hit(record=record, source_metadata=cached_metadata))
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.CACHE_HIT,
                progress=100,
                message="Lyrics job metadata cache hit",
                data=_small_progress_data(route=record.route, cache_hit=True, output_keys=list(record.output_files)),
            )
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.SUBTITLE_DONE,
                progress=100,
                message="Lyrics job completed from cache",
                data=_small_progress_data(route=record.route, cache_hit=True, output_keys=list(record.output_files)),
            )
            return job_status_payload(record)

        _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.CACHE_MISS, progress=10)
        selected_planner = _select_planner_for_query(
            decision=query_decision,
            planner=planner,
            no_network_planner=no_network_planner,
        )
        _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.LYRICS_SEARCH_STARTED, progress=20)
        result = selected_planner.plan(
            LyricsPlanRequest(
                audio_path=audio_path,
                title=query_decision.title,
                artist=query_decision.artist,
                requested_outputs=_parse_requested_outputs(requested_outputs),
                profile=profile,
                cache_hit=bool(payload.get("cache_hit", False)),
                query_source=query_decision.source,
                query_confidence=query_decision.confidence,
            )
        )
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.ROUTE_DECIDED,
            progress=45,
            data=_small_progress_data(route=result.selected_route.value, output_keys=list(result.outputs)),
        )
        if result.selected_route == RouteType.DIRECT_LRC:
            _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.DIRECT_LRC_USED, progress=55)
        if result.selected_route == RouteType.ALIGN_EXTERNAL_LYRICS:
            _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.ALIGNMENT_STARTED, progress=55)
        result = _apply_external_alignment_if_available(
            result=result,
            audio_path=audio_path,
            task_id=record.task_id,
            requested_outputs=requested_outputs,
            profile=profile,
            title=query_decision.title,
            artist=query_decision.artist,
            timeline_provider=timeline_provider,
            alignment_service=alignment_service,
            runtime_selection_service=runtime_selection_service,
            timeline_candidates=timeline_candidates,
            progress_emitter=progress_emitter,
            preview_store=preview_store,
        )
        if result.selected_route == RouteType.ALIGN_EXTERNAL_LYRICS:
            _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.ALIGNMENT_DONE, progress=70)
        result = _apply_ai_only_transcription_if_available(
            result=result,
            audio_path=audio_path,
            task_id=record.task_id,
            requested_outputs=requested_outputs,
            profile=profile,
            title=query_decision.title,
            artist=query_decision.artist,
            timeline_provider=timeline_provider,
            ai_only_service=ai_only_service,
            runtime_selection_service=runtime_selection_service,
            timeline_candidates=timeline_candidates,
            progress_emitter=progress_emitter,
            preview_store=preview_store,
        )
        if result.low_confidence:
            _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.LOW_CONFIDENCE, progress=75)
        stored_outputs = None
        if result.outputs:
            _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.FORMATTING_STARTED, progress=80)
            stored_outputs = storage.persist_job_outputs(task_id=record.task_id, outputs=result.outputs)
            _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.FORMATTING_DONE, progress=90)
        record = store.complete(record.task_id, result, stored_outputs=stored_outputs)
        metadata_store.save(_metadata_from_record(record))
        _emit_progress(progress_emitter, task_id=record.task_id, stage=ProgressStage.SUBTITLE_DONE, progress=100)
        return job_status_payload(record)
    except Exception as exc:
        logger.exception("Lyrics job task failed")
        try:
            storage.cleanup_job_outputs(record.task_id)
        except Exception:
            logger.warning("Could not remove incomplete job outputs", exc_info=True)
        if isinstance(exc, AIJobError):
            failure_code = exc.code
            safe_error = exc.safe_message
        else:
            failure_code = "AI_PROCESSING_FAILED"
            safe_error = "AI lyrics processing failed"
        record = store.fail(record.task_id, safe_error)
        metadata_store.save(
            replace(
                _metadata_from_record(record),
                failure_code=failure_code,
            )
        )
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.TASK_FAILED,
            progress=99,
            message=safe_error,
            data={"error": safe_error, "failure_code": failure_code},
        )
        return job_status_payload(record)
    finally:
        if payload.get("cleanup_audio"):
            try:
                if audio_path.exists():
                    audio_path.unlink()
            except Exception:
                logger.warning("Could not remove async lyrics job audio %s", audio_path, exc_info=True)


@app.post("/api/ai-media/lyrics/jobs")
async def create_lyrics_job(
    file: UploadFile | None = File(default=None),
    audio_path: str | None = Form(default=None),
    media_file_id: int | None = Form(default=None),
    title: str | None = Form(default=None),
    artist: str | None = Form(default=None),
    requested_outputs: str | None = Form(default=None),
    profile: str = Form(default="quality"),
    cache_hit: bool = Form(default=False),
    async_mode: bool = Form(default=False),
    planner: LyricsPlanningService = Depends(get_lyrics_planning_service),
    no_network_planner: LyricsPlanningService = Depends(get_no_network_lyrics_planning_service),
    query_policy: FilenameQueryPolicy = Depends(get_filename_query_policy),
    job_store: InMemoryLyricsJobStore = Depends(get_lyrics_job_store),
    storage: OutputStorage = Depends(get_output_storage),
    metadata_store: LyricsJobMetadataStore = Depends(get_job_metadata_store),
    redis_state_store: RedisJobStateStore = Depends(get_redis_job_state_store),
    timeline_provider: WhisperTimelineProvider = Depends(get_whisper_timeline_provider),
    alignment_service: ExternalLyricsAlignmentService = Depends(get_external_lyrics_alignment_service),
    runtime_selection_service: WhisperRuntimeSelectionService = Depends(get_whisper_runtime_selection_service),
    ai_only_service: AIOnlyTranscriptionService = Depends(get_ai_only_transcription_service),
    timeline_candidates: list[WhisperTimelineCandidate] = Depends(get_whisper_timeline_candidates),
    progress_emitter: Any | None = Depends(get_lyrics_progress_emitter),
    preview_store: LyricsPreviewStateStore = Depends(get_lyrics_preview_state_store),
    async_enabled: bool = Depends(get_lyrics_async_enabled),
    async_backend: str = Depends(get_lyrics_async_backend),
    lyrics_celery_task: Any = Depends(get_lyrics_celery_task),
) -> JSONResponse:
    temp_file_path: Path | None = None
    wants_async = async_mode or async_enabled or media_file_id is not None
    record = job_store.create_processing(queued=wants_async)
    _emit_progress(
        progress_emitter,
        task_id=record.task_id,
        stage=ProgressStage.TASK_CREATED,
        progress=0,
        message="Lyrics job created",
    )

    try:
        if media_file_id is not None:
            if file is not None or audio_path:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Provide media_file_id without file or audio_path",
                )
            if media_file_id <= 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="media_file_id must be a positive integer",
                )
            resolved_audio_path = Path(f"media-file-{media_file_id}.audio")
        else:
            resolved_audio_path, temp_file_path = _resolve_planning_audio_path(
                file=file,
                audio_path=audio_path,
                allow_external_path=False,
            )
        if wants_async:
            query_decision = query_policy.resolve(
                title=title,
                artist=artist,
                audio_path=resolved_audio_path,
            )
            record.title = query_decision.title
            record.artist = query_decision.artist
            record.query_source = query_decision.source
            record.query_confidence = query_decision.confidence
            if media_file_id is None:
                record.audio_sha256 = generate_audio_sha256(resolved_audio_path)
            record.request_signature = _build_job_request_signature(
                requested_outputs=requested_outputs,
                profile=profile,
                query_decision=query_decision,
            )
            queued_metadata = _metadata_from_record(record)
            metadata_store.save(queued_metadata)
            redis_state_store.save(queued_metadata)
            payload = _build_async_lyrics_payload(
                task_id=record.task_id,
                audio_path=resolved_audio_path,
                cleanup_audio=temp_file_path is not None,
                title=title,
                artist=artist,
                requested_outputs=requested_outputs,
                profile=profile,
                cache_hit=cache_hit,
            )
            payload["execution_spec_version"] = 1
            if media_file_id is not None:
                payload.pop("audio_path", None)
                payload["input_source"] = {
                    "type": "media_core",
                    "file_id": media_file_id,
                }
            try:
                use_celery_override = get_lyrics_celery_task in app.dependency_overrides
                if async_backend == "inprocess" and not use_celery_override:
                    _inprocess_executor.submit(
                        _run_inprocess_lyrics_job,
                        payload=payload,
                        job_store=job_store,
                        storage=storage,
                        metadata_store=metadata_store,
                        preview_store=preview_store,
                        timeline_provider=timeline_provider,
                    )
                else:
                    lyrics_celery_task.apply_async(args=[payload], task_id=record.task_id)
            except Exception as exc:
                logger.exception("Could not enqueue lyrics job task")
                record = job_store.fail(record.task_id, f"Could not enqueue lyrics job task: {exc}")
                metadata_store.save(_metadata_from_record(record))
                _emit_progress(
                    progress_emitter,
                    task_id=record.task_id,
                    stage=ProgressStage.TASK_FAILED,
                    progress=99,
                    message=record.error,
                    data={"error": record.error},
                )
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail=record.error,
                ) from exc
            temp_file_path = None
            return JSONResponse(
                status_code=status.HTTP_202_ACCEPTED,
                content=job_status_payload(record),
            )
        query_decision = query_policy.resolve(
            title=title,
            artist=artist,
            audio_path=resolved_audio_path,
        )
        record.title = query_decision.title
        record.artist = query_decision.artist
        record.query_source = query_decision.source
        record.query_confidence = query_decision.confidence
        record.audio_sha256 = generate_audio_sha256(resolved_audio_path)
        record.request_signature = _build_job_request_signature(
            requested_outputs=requested_outputs,
            profile=profile,
            query_decision=query_decision,
        )
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.CACHE_CHECK_STARTED,
            progress=5,
            message="Checking lyrics job metadata cache",
        )
        cached_metadata = metadata_store.find_completed_by_signature(
            audio_sha256=record.audio_sha256,
            request_signature=record.request_signature,
        )
        if cached_metadata is not None and _cached_output_files_are_safe(
            metadata=cached_metadata,
            storage=storage,
            requested_outputs=requested_outputs,
        ):
            source_task_id = cached_metadata.source_task_id or cached_metadata.task_id
            record = job_store.complete_from_cache(
                record.task_id,
                source_task_id=source_task_id,
                route=cached_metadata.selected_route,
                output_files=cached_metadata.output_files,
                quality_report_path=cached_metadata.quality_report_path,
            )
            metadata_store.save(
                _metadata_from_cache_hit(record=record, source_metadata=cached_metadata)
            )
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.CACHE_HIT,
                progress=100,
                message="Lyrics job metadata cache hit",
                data=_small_progress_data(
                    route=record.route,
                    cache_hit=True,
                    output_keys=list(record.output_files),
                    selected_format_count=len(record.output_files),
                ),
            )
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.SUBTITLE_DONE,
                progress=100,
                message="Lyrics job completed from cache",
                data=_small_progress_data(
                    route=record.route,
                    cache_hit=True,
                    output_keys=list(record.output_files),
                    selected_format_count=len(record.output_files),
                ),
            )
            return JSONResponse(
                status_code=status.HTTP_202_ACCEPTED,
                content=job_status_payload(record),
            )

        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.CACHE_MISS,
            progress=10,
            message="Lyrics job metadata cache miss",
            data=_small_progress_data(cache_hit=False),
        )

        selected_planner = _select_planner_for_query(
            decision=query_decision,
            planner=planner,
            no_network_planner=no_network_planner,
        )
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.LYRICS_SEARCH_STARTED,
            progress=20,
            message="Planning lyrics route",
        )
        result = selected_planner.plan(
            LyricsPlanRequest(
                audio_path=resolved_audio_path,
                title=query_decision.title,
                artist=query_decision.artist,
                requested_outputs=_parse_requested_outputs(requested_outputs),
                profile=profile,
                cache_hit=cache_hit,
                query_source=query_decision.source,
                query_confidence=query_decision.confidence,
            )
        )
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.ROUTE_DECIDED,
            progress=45,
            message="Lyrics route decided",
            data=_small_progress_data(
                route=result.selected_route.value,
                output_keys=list(result.outputs),
                low_confidence=result.low_confidence,
                warning_count=len(result.warnings),
            ),
        )
        if result.selected_route == RouteType.DIRECT_LRC:
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.DIRECT_LRC_USED,
                progress=55,
                message="Using direct synced LRC outputs",
                data=_small_progress_data(
                    route=result.selected_route.value,
                    output_keys=list(result.outputs),
                    selected_format_count=len(result.outputs),
                ),
            )
        if result.selected_route == RouteType.ALIGN_EXTERNAL_LYRICS:
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.ALIGNMENT_STARTED,
                progress=55,
                message="Starting external lyrics alignment",
                data=_small_progress_data(route=result.selected_route.value),
            )
        result = _apply_external_alignment_if_available(
            result=result,
            audio_path=resolved_audio_path,
            task_id=record.task_id,
            requested_outputs=requested_outputs,
            profile=profile,
            title=query_decision.title,
            artist=query_decision.artist,
            timeline_provider=timeline_provider,
            alignment_service=alignment_service,
            runtime_selection_service=runtime_selection_service,
            timeline_candidates=timeline_candidates,
            progress_emitter=progress_emitter,
            preview_store=preview_store,
        )
        if result.selected_route == RouteType.ALIGN_EXTERNAL_LYRICS:
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.ALIGNMENT_DONE,
                progress=70,
                message="External lyrics alignment finished",
                data=_small_progress_data(
                    route=result.selected_route.value,
                    output_keys=list(result.outputs),
                    low_confidence=result.low_confidence,
                    warning_count=len(result.alignment_warnings or []),
                ),
            )
        result = _apply_ai_only_transcription_if_available(
            result=result,
            audio_path=resolved_audio_path,
            task_id=record.task_id,
            requested_outputs=requested_outputs,
            profile=profile,
            title=query_decision.title,
            artist=query_decision.artist,
            timeline_provider=timeline_provider,
            ai_only_service=ai_only_service,
            runtime_selection_service=runtime_selection_service,
            timeline_candidates=timeline_candidates,
            progress_emitter=progress_emitter,
            preview_store=preview_store,
        )
        if result.low_confidence:
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.LOW_CONFIDENCE,
                progress=75,
                message="Lyrics job result has low confidence",
                data=_small_progress_data(
                    route=result.selected_route.value,
                    low_confidence=True,
                    warning_count=len(result.warnings),
                ),
            )
        stored_outputs = None
        if result.outputs:
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.FORMATTING_STARTED,
                progress=80,
                message="Persisting subtitle outputs",
                data=_small_progress_data(
                    route=result.selected_route.value,
                    output_keys=list(result.outputs),
                    selected_format_count=len(result.outputs),
                ),
            )
            stored_outputs = storage.persist_job_outputs(
                task_id=record.task_id,
                outputs=result.outputs,
            )
            _emit_progress(
                progress_emitter,
                task_id=record.task_id,
                stage=ProgressStage.FORMATTING_DONE,
                progress=90,
                message="Subtitle outputs persisted",
                data=_small_progress_data(
                    route=result.selected_route.value,
                    output_keys=list(stored_outputs.files),
                    selected_format_count=len(stored_outputs.files),
                ),
            )
        record = job_store.complete(record.task_id, result, stored_outputs=stored_outputs)
        metadata_store.save(_metadata_from_record(record))
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.SUBTITLE_DONE,
            progress=100,
            message="Lyrics job completed",
            data=_small_progress_data(
                route=record.route,
                cache_hit=record.cache_hit,
                output_keys=list(record.output_files),
                low_confidence=result.low_confidence,
                warning_count=len(result.warnings),
                selected_format_count=len(record.output_files),
            ),
        )
    except HTTPException:
        record = job_store.fail(record.task_id, "invalid request")
        metadata_store.save(_metadata_from_record(record))
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.TASK_FAILED,
            progress=100,
            message="invalid request",
            data={"error": "invalid request"},
        )
        raise
    except Exception as exc:
        logger.exception("Lyrics job planning failed")
        record = job_store.fail(record.task_id, str(exc))
        metadata_store.save(_metadata_from_record(record))
        _emit_progress(
            progress_emitter,
            task_id=record.task_id,
            stage=ProgressStage.TASK_FAILED,
            progress=100,
            message=str(exc),
            data={"error": str(exc)},
        )
    finally:
        if file is not None:
            await file.close()
        if temp_file_path is not None:
            try:
                if temp_file_path.exists():
                    temp_file_path.unlink()
            except Exception:
                logger.warning("Khong the xoa file tam lyrics job %s", temp_file_path, exc_info=True)

    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content=job_status_payload(record),
    )


def _prefer_fresher_metadata(
    record: LyricsJobRecord | None,
    metadata: LyricsJobMetadata | None,
) -> LyricsJobMetadata | None:
    if metadata is None:
        return None
    if record is None:
        return metadata
    if record.status in {"PENDING", "QUEUED", "PROCESSING"} and (
        metadata.status in {"COMPLETED", "FAILED"}
        or metadata.progress > record.progress
    ):
        return metadata
    return None


def _run_inprocess_lyrics_job(
    *,
    payload: dict[str, Any],
    job_store: InMemoryLyricsJobStore,
    storage: OutputStorage,
    metadata_store: LyricsJobMetadataStore,
    preview_store: LyricsPreviewStateStore,
    timeline_provider: WhisperTimelineProvider,
) -> None:
    from ai_lyric_system.ai_worker.job_runner import run_lyrics_job

    task_id = str(payload.get("task_id") or "")
    try:
        run_lyrics_job(
            payload,
            settings=load_settings(),
            metadata_store=metadata_store,
            job_store=job_store,
            storage=storage,
            preview_store=preview_store,
            timeline_provider=timeline_provider,
        )
    except Exception as exc:
        logger.exception("In-process lyrics job %s failed", task_id)
        try:
            job_store.fail(task_id, str(exc))
        except Exception:
            pass


@app.get("/api/ai-media/remote-session")
async def get_remote_session_status(
    _internal_auth: None = Depends(require_internal_ai_secret),
    store: RemoteSessionConfigStore = Depends(get_remote_session_store),
) -> dict[str, Any]:
    return store.public_status()


@app.put("/api/ai-media/remote-session")
async def update_remote_session(
    body: RemoteSessionUpdatePayload,
    _internal_auth: None = Depends(require_internal_ai_secret),
    store: RemoteSessionConfigStore = Depends(get_remote_session_store),
) -> dict[str, Any]:
    settings = load_settings()
    try:
        return store.update(
            session_url=body.session_url,
            session_key=body.session_key,
            whisper_model=body.whisper_model,
            enable_demucs=body.enable_demucs,
            language=body.language,
            allow_loopback=settings.remote_ai_allow_loopback,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@app.post("/api/ai-media/remote-session/test")
async def test_remote_session(
    body: RemoteSessionTestPayload | None = None,
    _internal_auth: None = Depends(require_internal_ai_secret),
    store: RemoteSessionConfigStore = Depends(get_remote_session_store),
) -> dict[str, Any]:
    settings = load_settings()
    creds = store.get_credentials()
    url = (body.session_url if body and body.session_url else None) or (
        creds.session_url if creds else None
    )
    key = (body.session_key if body and body.session_key else None) or (
        creds.session_key if creds else None
    )
    if not url or not key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide session_url and session_key or configure a session first",
        )
    try:
        client = RemoteSessionClient(
            url,
            key,
            allow_loopback=settings.remote_ai_allow_loopback,
            timeout=min(15.0, settings.remote_ai_timeout_seconds),
        )
        health = client.health()
        result = {
            "ok": True,
            "gpu_name": health.get("gpu_name"),
            "device": health.get("device"),
            "platform": health.get("platform"),
            "session_id": health.get("session_id"),
            "runtime_version": health.get("runtime_version"),
            "error": None,
        }
        store.record_health(result)
        return {"ok": True, "health": health, "remote_session": store.public_status()}
    except RemoteSessionError as exc:
        result = {"ok": False, "error": exc.safe_message, "code": exc.code}
        store.record_health(result)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST
            if exc.code in {"REMOTE_SESSION_INVALID_CONFIG", "REMOTE_SESSION_AUTH_FAILED"}
            else status.HTTP_502_BAD_GATEWAY,
            detail=exc.safe_message,
        ) from exc
    except AIJobError as exc:
        result = {"ok": False, "error": exc.safe_message, "code": exc.code}
        store.record_health(result)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=exc.safe_message,
        ) from exc


@app.delete("/api/ai-media/remote-session")
async def clear_remote_session(
    _internal_auth: None = Depends(require_internal_ai_secret),
    store: RemoteSessionConfigStore = Depends(get_remote_session_store),
) -> dict[str, Any]:
    return store.clear()


@app.get("/api/ai-media/lyrics/jobs/{task_id}")
async def get_lyrics_job_status(
    task_id: str,
    job_store: InMemoryLyricsJobStore = Depends(get_lyrics_job_store),
    metadata_store: LyricsJobMetadataStore = Depends(get_job_metadata_store),
    redis_state_store: RedisJobStateStore = Depends(get_redis_job_state_store),
) -> dict[str, Any]:
    redis_state = redis_state_store.get(task_id)
    if redis_state is not None:
        metadata = _metadata_from_redis_state(redis_state, metadata_store)
        return _status_payload_from_metadata(metadata)
    record = job_store.get(task_id)
    metadata = metadata_store.get(task_id)
    fresher = _prefer_fresher_metadata(record, metadata)
    if fresher is not None:
        return _status_payload_from_metadata(fresher)
    if record is not None:
        return job_status_payload(record)
    if metadata is None:
        raise _job_not_found(task_id)
    return _status_payload_from_metadata(metadata)


@app.get("/api/ai-media/lyrics/jobs/{task_id}/preview")
async def get_lyrics_job_preview(
    task_id: str,
    _internal_auth: None = Depends(require_internal_ai_secret),
    metadata_store: LyricsJobMetadataStore = Depends(get_job_metadata_store),
    redis_state_store: RedisJobStateStore = Depends(get_redis_job_state_store),
    preview_store: LyricsPreviewStateStore = Depends(get_lyrics_preview_state_store),
) -> dict[str, Any]:
    redis_state = redis_state_store.get(task_id)
    metadata = None
    if redis_state is not None:
        metadata = _metadata_from_redis_state(redis_state, metadata_store)
    else:
        metadata = metadata_store.get(task_id)

    preview = preview_store.get(task_id)
    if metadata is None and preview is None:
        raise _job_not_found(task_id)

    snapshot = preview or LyricsPreviewStateStore.empty(task_id)
    return {
        "task_id": task_id,
        "status": metadata.status if metadata is not None else "PROCESSING",
        "current_stage": metadata.current_stage if metadata is not None else None,
        "progress": metadata.progress if metadata is not None else 0,
        "preview_revision": int(snapshot.get("preview_revision") or 0),
        "lines": snapshot.get("lines") if isinstance(snapshot.get("lines"), list) else [],
        "updated_at": snapshot.get("updated_at"),
        "error": metadata.error if metadata is not None and metadata.status == JOB_STATUS_FAILED else None,
        "failure_code": metadata.failure_code
        if metadata is not None and metadata.status == JOB_STATUS_FAILED
        else None,
    }


@app.get("/api/ai-media/lyrics/jobs/{task_id}/result")
async def get_lyrics_job_result(
    task_id: str,
    job_store: InMemoryLyricsJobStore = Depends(get_lyrics_job_store),
    metadata_store: LyricsJobMetadataStore = Depends(get_job_metadata_store),
    redis_state_store: RedisJobStateStore = Depends(get_redis_job_state_store),
) -> dict[str, Any]:
    redis_state = redis_state_store.get(task_id)
    if redis_state is not None:
        metadata = _metadata_from_redis_state(redis_state, metadata_store)
        if metadata.status == JOB_STATUS_FAILED:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "task_id": metadata.task_id,
                    "status": metadata.status,
                    "error": metadata.error,
                    "failure_code": metadata.failure_code,
                },
            )
        if metadata.status != "COMPLETED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "task_id": metadata.task_id,
                    "status": metadata.status,
                    "error": "Lyrics job result is not ready",
                },
            )
        return _result_payload_from_metadata(metadata)
    record = job_store.get(task_id)
    metadata = metadata_store.get(task_id)
    fresher = _prefer_fresher_metadata(record, metadata)
    if fresher is not None or record is None:
        target_meta = fresher or metadata
        if target_meta is None:
            raise _job_not_found(task_id)
        if target_meta.status == JOB_STATUS_FAILED:
            detail: dict[str, Any] = {
                "task_id": target_meta.task_id,
                "status": target_meta.status,
                "error": target_meta.error,
            }
            if target_meta.failure_code is not None:
                detail["failure_code"] = target_meta.failure_code
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=detail,
            )
        if target_meta.status != "COMPLETED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "task_id": target_meta.task_id,
                    "status": target_meta.status,
                    "error": "Lyrics job result is not ready",
                },
            )
        return _result_payload_from_metadata(target_meta)
    if record.status == JOB_STATUS_FAILED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "task_id": record.task_id,
                "status": record.status,
                "error": record.error,
            },
        )
    if record.result is None:
        if record.cache_hit:
            metadata = metadata_store.get(record.task_id)
            if metadata is not None:
                return _result_payload_from_metadata(metadata)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "task_id": record.task_id,
                "status": record.status,
                "error": "Lyrics job result is not ready",
            },
        )
    return {
        "task_id": record.task_id,
        "status": record.status,
        **_plan_result_to_dict(record.result),
        "output_files": record.output_files,
        **output_contract_payload(
            status=record.status,
            output_files=record.output_files,
            warnings=[
                *record.result.warnings,
                *(record.result.alignment_warnings or []),
            ],
            error=record.error,
        ),
        "quality_report_path": record.quality_report_path,
        "cache_hit": record.cache_hit,
        "source_task_id": record.source_task_id,
    }


@app.get("/api/ai-media/lyrics/jobs/{task_id}/outputs/{output_format}")
async def get_lyrics_job_output_file(
    task_id: str,
    output_format: str,
    job_store: InMemoryLyricsJobStore = Depends(get_lyrics_job_store),
    metadata_store: LyricsJobMetadataStore = Depends(get_job_metadata_store),
    redis_state_store: RedisJobStateStore = Depends(get_redis_job_state_store),
    storage: OutputStorage = Depends(get_output_storage),
) -> FileResponse:
    normalized_format = output_format.strip().lower()
    if normalized_format not in SUPPORTED_OUTPUT_DOWNLOADS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported output format",
        )

    output_files = _output_files_for_task(
        task_id=task_id,
        job_store=job_store,
        metadata_store=metadata_store,
        redis_state_store=redis_state_store,
    )
    if output_files is None:
        raise _job_not_found(task_id)

    stored_path = output_files.get(normalized_format)
    if not stored_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Output file not found",
        )

    output_path = _resolve_safe_output_file(stored_path=stored_path, storage=storage)
    if output_path is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Output file not found",
        )

    return FileResponse(
        path=output_path,
        media_type=SUPPORTED_OUTPUT_DOWNLOADS[normalized_format],
        filename=output_path.name,
    )


def get_transcribe_config(
    model: str = Form(default="medium"),
    task: str = Form(default="transcribe"),
    word_timestamps: bool = Form(default=False),
    vad: bool = Form(default=False),
) -> TranscribeConfig:
    return TranscribeConfig(
        model=model,
        task=task,
        word_timestamps=word_timestamps,
        vad=vad,
    )


def _normalize_config(config: TranscribeConfig) -> dict[str, Any]:
    runtime = build_runtime_config("auto")
    requested_model = config.model or "medium"
    if requested_model == "auto":
        requested_model = recommend_model(runtime)

    return {
        "model": resolve_model_name(requested_model, runtime, False),
        "task": config.task,
        "language": None,
        "word_timestamps": config.word_timestamps,
        "vad": config.vad,
        "beam_size": 5,
    }


@app.post(
    "/api/transcribe",
    responses={
        200: {"description": "Cache hit"},
        202: {"model": TaskResponse, "description": "Task queued"},
    },
)
async def transcribe_audio(
    file: UploadFile = File(...),
    config: TranscribeConfig = Depends(get_transcribe_config),
) -> dict[str, Any]:
    safe_filename = Path(file.filename or "upload.bin").name
    temp_file_path = INPUT_DIR / f"{uuid4().hex}_{safe_filename}"

    try:
        with temp_file_path.open("wb") as output_file:
            shutil.copyfileobj(file.file, output_file)

        normalized_config = _normalize_config(config)
        audio_hash = generate_audio_hash(temp_file_path)
        config_hash = generate_config_hash(normalized_config)
        cache_key = f"{audio_hash}_{config_hash}"

        cached_payload = get_cached_lyrics(cache_key)
        if cached_payload is not None:
            if os.path.exists(temp_file_path):
                os.remove(temp_file_path)
            return {
                "status": "SUCCESS",
                "message": "Cache hit",
                "data": cached_payload,
            }

        task = process_audio_task.delay(str(temp_file_path), normalized_config)
        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content={
                "task_id": task.id,
                "status": "PENDING",
                "message": "Task da duoc dua vao hang doi.",
            },
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Khong the tao task transcribe")
        try:
            if os.path.exists(temp_file_path):
                os.remove(temp_file_path)
        except Exception:
            logger.warning("Khong the don file tam sau khi transcribe endpoint loi.", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Khong the xu ly upload: {exc}",
        ) from exc
    finally:
        await file.close()


@app.get("/api/status/{task_id}")
async def get_task_status(task_id: str) -> dict[str, Any]:
    try:
        task_result = AsyncResult(task_id, app=celery_app)
        response: dict[str, Any] = {
            "task_id": task_id,
            "status": task_result.status,
        }

        if task_result.successful():
            response["data"] = task_result.result
        elif task_result.failed():
            response["error"] = str(task_result.info)
        elif task_result.info is not None and isinstance(task_result.info, dict):
            response["meta"] = task_result.info

        return response
    except Exception as exc:
        logger.exception("Khong the lay trang thai task %s", task_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Khong the truy van task status: {exc}",
        ) from exc


@app.websocket("/api/ws/stream/{task_id}")
@app.websocket("/api/stream/{task_id}")
async def stream_transcript(task_id: str, websocket: WebSocket) -> None:
    channel_name = f"stream:{task_id}"
    redis_client: aioredis.Redis | None = None
    pubsub = None
    should_close_websocket = False

    try:
        await websocket.accept()

        redis_client = aioredis.Redis(
            host=os.getenv("REDIS_HOST", "localhost"),
            port=int(os.getenv("REDIS_PORT", "6379")),
            db=int(os.getenv("REDIS_DB", "0")),
            decode_responses=True,
        )
        pubsub = redis_client.pubsub()
        await pubsub.subscribe(channel_name)

        async for message in pubsub.listen():
            if message.get("type") != "message":
                continue

            data = message["data"]

            try:
                await websocket.send_text(data)
            except WebSocketDisconnect:
                break
            except Exception:
                break

            try:
                payload = json.loads(data)
            except json.JSONDecodeError:
                payload = None

            if (
                payload
                and payload.get("type") == "status"
                and payload.get("status") in ["COMPLETED", "FAILED"]
            ):
                should_close_websocket = True
                break
    except WebSocketDisconnect:
        logger.info("WebSocket stream ngat ket noi cho task %s", task_id)
    except Exception as exc:
        logger.exception("WebSocket stream loi cho task %s", task_id)
        try:
            await websocket.close()
        except Exception:
            logger.debug("Bo qua loi dong websocket cho task %s: %s", task_id, exc, exc_info=True)
    finally:
        if should_close_websocket:
            try:
                await websocket.close()
            except Exception:
                logger.debug("Bo qua loi dong websocket cho task %s", task_id, exc_info=True)

        if pubsub is not None:
            try:
                await pubsub.unsubscribe(channel_name)
            except Exception:
                logger.debug("Bo qua loi unsubscribe Redis Pub/Sub cho task %s", task_id, exc_info=True)
            try:
                if hasattr(pubsub, "aclose"):
                    await pubsub.aclose()
                else:
                    await pubsub.close()
            except Exception:
                logger.debug("Bo qua loi dong Redis Pub/Sub cho task %s", task_id, exc_info=True)

        if redis_client is not None:
            try:
                if hasattr(redis_client, "aclose"):
                    await redis_client.aclose()
                else:
                    await redis_client.close()
            except Exception:
                logger.debug("Bo qua loi dong Redis client cho task %s", task_id, exc_info=True)


# ---------------------------------------------------------------------------
# Smart Mood Internal AI Endpoints (x-ai-media-secret)
# ---------------------------------------------------------------------------


class MoodPredictFromFilePayload(BaseModel):
    media_file_id: int


class MoodKnnCandidate(BaseModel):
    media_id: int
    mood_label: str | None = None
    mood_confidence: float | None = None
    audio_features: list[float] | dict[str, float] | None = None


class MoodRecommendKnnPayload(BaseModel):
    target_mood: str | None = None
    seed_features: list[float] | dict[str, float] | None = None
    prompt: str | None = None
    limit: int = 20
    candidates: list[MoodKnnCandidate] = []


class MaintenanceCleanupPayload(BaseModel):
    clean_temp_files: bool = True
    rotate_logs: bool = True


def _raise_smart_mood_http(exc: SmartMoodError) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail={"code": exc.code, "message": exc.message},
    ) from exc


@app.post(
    "/internal/ai/models/load",
    dependencies=[Depends(require_internal_ai_secret)],
)
async def internal_load_mood_model(
    model_file: UploadFile = File(...),
    version: str = Form(...),
    expected_sha256: str = Form(...),
    feature_schema_json: str | None = Form(default=None),
) -> dict[str, Any]:
    raw_bytes = await model_file.read()
    try:
        return smart_mood_runtime.load_model_bytes(
            raw_bytes,
            version=version,
            expected_sha256=expected_sha256,
            feature_schema_json=feature_schema_json,
        )
    except SmartMoodError as exc:
        _raise_smart_mood_http(exc)


@app.get(
    "/internal/ai/models/active",
    dependencies=[Depends(require_internal_ai_secret)],
)
async def internal_get_active_mood_model() -> dict[str, Any]:
    return smart_mood_runtime.get_active_status()


@app.post(
    "/internal/ai/mood/predict-from-file",
    dependencies=[Depends(require_internal_ai_secret)],
)
async def internal_predict_mood_from_file(
    payload: MoodPredictFromFilePayload,
) -> dict[str, Any]:
    if not smart_mood_runtime.get_active_status()["loaded"]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "MODEL_NOT_LOADED",
                "message": "No active Smart Mood model is loaded in RAM",
            },
        )

    settings = load_settings()
    acquirer = MediaInputAcquirer(settings=settings)
    acquired = None
    try:
        acquired = acquirer.acquire(
            {"input_source": {"type": "media_core", "file_id": payload.media_file_id}}
        )
        return smart_mood_runtime.predict_from_audio_path(acquired.path)
    except SmartMoodError as exc:
        _raise_smart_mood_http(exc)
    except TransientAIJobError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": exc.code, "message": str(exc)},
        ) from exc
    except AIJobError as exc:
        code_status = (
            status.HTTP_404_NOT_FOUND
            if exc.code == "INPUT_NOT_FOUND"
            else status.HTTP_422_UNPROCESSABLE_ENTITY
        )
        raise HTTPException(
            status_code=code_status,
            detail={"code": exc.code, "message": str(exc)},
        ) from exc
    finally:
        if acquired is not None and acquired.temporary:
            acquired.path.unlink(missing_ok=True)


@app.post(
    "/internal/ai/mood/recommend-knn",
    dependencies=[Depends(require_internal_ai_secret)],
)
async def internal_recommend_mood_knn(
    payload: MoodRecommendKnnPayload,
) -> dict[str, Any]:
    try:
        return smart_mood_runtime.recommend_knn(
            target_mood=payload.target_mood,
            seed_features=payload.seed_features,
            prompt=payload.prompt,
            limit=payload.limit,
            candidates=[cand.model_dump() for cand in payload.candidates],
        )
    except SmartMoodError as exc:
        _raise_smart_mood_http(exc)


@app.post(
    "/internal/ai/maintenance/cleanup",
    dependencies=[Depends(require_internal_ai_secret)],
)
async def internal_maintenance_cleanup(
    payload: MaintenanceCleanupPayload | None = None,
) -> dict[str, Any]:
    body = payload or MaintenanceCleanupPayload()
    settings = load_settings()
    temp_roots = [settings.temp_root, settings.input_dir / "jobs"]
    log_dir = settings.service_root / "logs"
    return smart_mood_runtime.run_cleanup(
        temp_roots=temp_roots,
        log_dir=log_dir,
        clean_temp_files=body.clean_temp_files,
        rotate_logs=body.rotate_logs,
    )
