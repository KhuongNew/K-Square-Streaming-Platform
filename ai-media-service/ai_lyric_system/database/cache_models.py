from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


CACHE_SCHEMA_VERSION = 1
SUBTITLE_FORMATTING_VERSION = "subtitle-v1"


class LyricsSourceType(StrEnum):
    CACHE = "cache"
    LRCLIB_DIRECT = "lrclib_direct"
    LRCLIB_ALIGNED = "lrclib_aligned"
    GENIUS_ALIGNED = "genius_aligned"
    AI_ONLY = "ai_only"
    LOW_CONFIDENCE = "low_confidence"


@dataclass(frozen=True)
class CacheIdentity:
    audio_sha256: str
    config_hash: str

    @property
    def cache_key(self) -> str:
        return f"{self.audio_sha256}_{self.config_hash}"
