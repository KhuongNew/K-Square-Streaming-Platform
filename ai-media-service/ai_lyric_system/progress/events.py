from __future__ import annotations

import json
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class ProgressStage(StrEnum):
    TASK_CREATED = "task_created"
    CACHE_CHECK_STARTED = "cache_check_started"
    CACHE_HIT = "cache_hit"
    CACHE_MISS = "cache_miss"
    AUDIO_PROBE_STARTED = "audio_probe_started"
    AUDIO_PROBE_DONE = "audio_probe_done"
    LYRICS_SEARCH_STARTED = "lyrics_search_started"
    LYRICS_CANDIDATE_FOUND = "lyrics_candidate_found"
    LYRICS_NOT_FOUND = "lyrics_not_found"
    LYRICS_PROVIDER_FAILED = "lyrics_provider_failed"
    CONFIDENCE_SCORED = "confidence_scored"
    ROUTE_DECIDED = "route_decided"
    DIRECT_LRC_USED = "direct_lrc_used"
    DEMUCS_STARTED = "demucs_started"
    DEMUCS_DONE = "demucs_done"
    WHISPER_STARTED = "whisper_started"
    WHISPER_SEGMENT = "whisper_segment"
    WHISPER_DONE = "whisper_done"
    ALIGNMENT_STARTED = "alignment_started"
    ALIGNMENT_DONE = "alignment_done"
    LOW_CONFIDENCE = "low_confidence"
    FORMATTING_STARTED = "formatting_started"
    FORMATTING_DONE = "formatting_done"
    SUBTITLE_DONE = "subtitle_done"
    TASK_FAILED = "task_failed"


@dataclass(frozen=True)
class ProgressEvent:
    task_id: str
    stage: ProgressStage | str
    progress: int = 0
    message: str | None = None
    data: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        object.__setattr__(self, "progress", max(0, min(100, int(self.progress))))
        if self.data is None:
            object.__setattr__(self, "data", {})

    def to_dict(self) -> dict[str, Any]:
        return {
            "task_id": self.task_id,
            "stage": self.stage.value if isinstance(self.stage, ProgressStage) else self.stage,
            "progress": self.progress,
            "message": self.message,
            "data": self.data,
        }

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), ensure_ascii=False)
