from __future__ import annotations

import json
from typing import Any, Protocol

from ai_lyric_system.progress.events import ProgressEvent, ProgressStage


class ProgressPublisher(Protocol):
    def publish(self, channel: str, payload: str) -> Any:
        ...


class RedisProgressEmitter:
    def __init__(
        self,
        publisher: ProgressPublisher,
        *,
        emit_legacy: bool = False,
        channel_prefix: str = "stream",
    ) -> None:
        self.publisher = publisher
        self.emit_legacy = emit_legacy
        self.channel_prefix = channel_prefix

    def emit(self, event: ProgressEvent) -> bool:
        try:
            channel = self._channel(event.task_id)
            self.publisher.publish(channel, event.to_json())
            if self.emit_legacy:
                legacy_payload = self._legacy_payload(event)
                if legacy_payload is not None:
                    self.publisher.publish(channel, json.dumps(legacy_payload, ensure_ascii=False))
            return True
        except Exception:
            return False

    def emit_stage(
        self,
        *,
        task_id: str,
        stage: ProgressStage | str,
        progress: int = 0,
        message: str | None = None,
        data: dict[str, Any] | None = None,
    ) -> bool:
        return self.emit(
            ProgressEvent(
                task_id=task_id,
                stage=stage,
                progress=progress,
                message=message,
                data=data or {},
            )
        )

    def _channel(self, task_id: str) -> str:
        return f"{self.channel_prefix}:{task_id}"

    def _legacy_payload(self, event: ProgressEvent) -> dict[str, Any] | None:
        stage = event.stage.value if isinstance(event.stage, ProgressStage) else event.stage
        if stage == ProgressStage.WHISPER_SEGMENT.value:
            return {
                "type": "segment",
                "data": event.data,
            }

        status = self._legacy_status(stage)
        if status is None:
            return None

        payload: dict[str, Any] = {
            "type": "status",
            "status": status,
        }
        if stage == ProgressStage.TASK_FAILED.value:
            payload["error"] = event.message or event.data.get("error") or "Task failed"
        elif event.message is not None:
            payload["message"] = event.message
        return payload

    def _legacy_status(self, stage: str) -> str | None:
        if stage == ProgressStage.TASK_FAILED.value:
            return "FAILED"
        if stage == ProgressStage.SUBTITLE_DONE.value:
            return "COMPLETED"
        return "PROCESSING"
