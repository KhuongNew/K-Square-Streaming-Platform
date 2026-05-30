from __future__ import annotations

import json
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.progress.events import ProgressEvent, ProgressStage  # noqa: E402
from ai_lyric_system.progress.redis_emitter import RedisProgressEmitter  # noqa: E402


class FakePublisher:
    def __init__(self, *, fail: bool = False) -> None:
        self.fail = fail
        self.published: list[tuple[str, str]] = []

    def publish(self, channel: str, payload: str) -> None:
        if self.fail:
            raise RuntimeError("publish failed")
        self.published.append((channel, payload))


def payload_at(publisher: FakePublisher, index: int) -> dict:
    return json.loads(publisher.published[index][1])


def test_structured_event_publishes_to_task_channel() -> None:
    publisher = FakePublisher()
    emitter = RedisProgressEmitter(publisher)

    ok = emitter.emit(
        ProgressEvent(
            task_id="task-1",
            stage=ProgressStage.AUDIO_PROBE_DONE,
            progress=20,
            message="probe done",
            data={"duration": 120},
        )
    )

    assert ok is True
    assert publisher.published[0][0] == "stream:task-1"
    assert payload_at(publisher, 0)["stage"] == "audio_probe_done"


def test_emit_stage_builds_and_publishes_event() -> None:
    publisher = FakePublisher()
    emitter = RedisProgressEmitter(publisher)

    ok = emitter.emit_stage(
        task_id="task-2",
        stage=ProgressStage.ROUTE_DECIDED,
        progress=35,
        message="route decided",
        data={"route": "AI_ONLY"},
    )

    assert ok is True
    assert payload_at(publisher, 0) == {
        "task_id": "task-2",
        "stage": "route_decided",
        "progress": 35,
        "message": "route decided",
        "data": {"route": "AI_ONLY"},
    }


def test_legacy_status_event_can_be_emitted() -> None:
    publisher = FakePublisher()
    emitter = RedisProgressEmitter(publisher, emit_legacy=True)

    ok = emitter.emit_stage(
        task_id="task-3",
        stage=ProgressStage.FORMATTING_STARTED,
        progress=80,
        message="formatting",
    )

    assert ok is True
    assert len(publisher.published) == 2
    assert payload_at(publisher, 1) == {
        "type": "status",
        "status": "PROCESSING",
        "message": "formatting",
    }


def test_legacy_failure_event_uses_error_field() -> None:
    publisher = FakePublisher()
    emitter = RedisProgressEmitter(publisher, emit_legacy=True)

    ok = emitter.emit_stage(
        task_id="task-4",
        stage=ProgressStage.TASK_FAILED,
        progress=100,
        message="boom",
    )

    assert ok is True
    assert payload_at(publisher, 1) == {
        "type": "status",
        "status": "FAILED",
        "error": "boom",
    }


def test_legacy_segment_event_can_be_emitted() -> None:
    publisher = FakePublisher()
    emitter = RedisProgressEmitter(publisher, emit_legacy=True)

    ok = emitter.emit_stage(
        task_id="task-5",
        stage=ProgressStage.WHISPER_SEGMENT,
        progress=60,
        data={"start": 1.0, "end": 2.0, "text": "hello"},
    )

    assert ok is True
    assert payload_at(publisher, 1) == {
        "type": "segment",
        "data": {"start": 1.0, "end": 2.0, "text": "hello"},
    }


def test_publish_failure_returns_false() -> None:
    publisher = FakePublisher(fail=True)
    emitter = RedisProgressEmitter(publisher)

    ok = emitter.emit_stage(task_id="task-6", stage=ProgressStage.TASK_CREATED)

    assert ok is False
    assert publisher.published == []
