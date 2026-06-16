from __future__ import annotations

import json
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.database.lyrics_preview_state import (  # noqa: E402
    PREVIEW_TTL_SECONDS,
    LyricsPreviewStateStore,
)


class FakeRedis:
    def __init__(self) -> None:
        self.values: dict[str, str] = {}
        self.expirations: dict[str, int] = {}

    def get(self, key: str) -> str | None:
        return self.values.get(key)

    def set(self, key: str, value: str, *, ex: int) -> bool:
        self.values[key] = value
        self.expirations[key] = ex
        return True


def test_preview_state_saves_unicode_lines_with_ttl_and_revision() -> None:
    redis = FakeRedis()
    store = LyricsPreviewStateStore(client=redis)

    snapshot = store.save_lines(
        "task-1",
        [
            {"index": 1, "startMs": 1000, "endMs": 2000, "text": "Xin chào"},
            {"index": 0, "startMs": 0, "endMs": 800, "text": "Mở đầu"},
        ],
    )

    assert snapshot is not None
    assert snapshot["preview_revision"] == 1
    assert snapshot["lines"][0]["text"] == "Mở đầu"
    assert redis.expirations["ai:lyrics:preview:task-1"] == PREVIEW_TTL_SECONDS
    assert json.loads(redis.values["ai:lyrics:preview:task-1"])["lines"][1]["text"] == "Xin chào"


def test_preview_state_does_not_increment_when_lines_are_unchanged() -> None:
    store = LyricsPreviewStateStore(client=FakeRedis())

    first = store.save_lines("task-2", [{"index": 0, "startMs": 0, "endMs": 500, "text": "A"}])
    second = store.save_lines("task-2", [{"index": 0, "startMs": 0, "endMs": 500, "text": "A"}])

    assert first is not None
    assert second is not None
    assert first["preview_revision"] == 1
    assert second["preview_revision"] == 1
