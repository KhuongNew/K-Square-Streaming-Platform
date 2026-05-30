from __future__ import annotations

import json
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.progress.events import ProgressEvent, ProgressStage  # noqa: E402


def test_progress_event_serializes_to_dict_and_json() -> None:
    event = ProgressEvent(
        task_id="task-1",
        stage=ProgressStage.ROUTE_DECIDED,
        progress=42,
        message="Route selected",
        data={"route": "DIRECT_LRC"},
    )

    assert event.to_dict() == {
        "task_id": "task-1",
        "stage": "route_decided",
        "progress": 42,
        "message": "Route selected",
        "data": {"route": "DIRECT_LRC"},
    }
    assert json.loads(event.to_json()) == event.to_dict()


def test_progress_event_clamps_progress() -> None:
    assert ProgressEvent(task_id="a", stage=ProgressStage.TASK_CREATED, progress=-5).progress == 0
    assert ProgressEvent(task_id="a", stage=ProgressStage.TASK_CREATED, progress=150).progress == 100


def test_progress_event_data_defaults_to_empty_dict() -> None:
    assert ProgressEvent(task_id="a", stage=ProgressStage.TASK_CREATED).data == {}


def test_progress_stage_contains_required_names() -> None:
    expected = {
        "task_created",
        "cache_check_started",
        "cache_hit",
        "cache_miss",
        "audio_probe_started",
        "audio_probe_done",
        "lyrics_search_started",
        "lyrics_candidate_found",
        "lyrics_not_found",
        "lyrics_provider_failed",
        "confidence_scored",
        "route_decided",
        "direct_lrc_used",
        "demucs_started",
        "demucs_done",
        "whisper_started",
        "whisper_segment",
        "whisper_done",
        "alignment_started",
        "alignment_done",
        "low_confidence",
        "formatting_started",
        "formatting_done",
        "subtitle_done",
        "task_failed",
    }

    assert {stage.value for stage in ProgressStage} == expected
