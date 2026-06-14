from __future__ import annotations

from typing import Any

from ai_lyric_system.database.job_metadata import LyricsJobMetadataStore
from ai_lyric_system.progress.events import ProgressEvent, ProgressStage


class DurableProgressEmitter:
    def __init__(
        self,
        metadata_store: LyricsJobMetadataStore,
        publisher: Any | None = None,
        state_store: Any | None = None,
    ) -> None:
        self.metadata_store = metadata_store
        self.publisher = publisher
        self.state_store = state_store

    def emit(self, event: ProgressEvent) -> bool:
        stage = event.stage.value if isinstance(event.stage, ProgressStage) else str(event.stage)
        if stage == ProgressStage.SUBTITLE_DONE.value:
            status = "COMPLETED"
            progress = 100
        elif stage == ProgressStage.TASK_FAILED.value:
            status = "FAILED"
            progress = min(event.progress, 99)
        else:
            status = "PROCESSING"
            progress = min(event.progress, 99)

        failure_code = event.data.get("failure_code") if event.data else None
        self.metadata_store.update_progress(
            event.task_id,
            status=status,
            stage=stage,
            progress=progress,
            error=event.message if status == "FAILED" else None,
            failure_code=failure_code,
        )
        if self.state_store is not None:
            metadata = self.metadata_store.get(event.task_id)
            if metadata is not None:
                self.state_store.save(metadata)
        if self.publisher is None:
            return True
        return bool(self.publisher.emit(event))
