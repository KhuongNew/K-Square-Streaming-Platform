from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


class LyricsProviderError(RuntimeError):
    pass


@dataclass(frozen=True)
class LyricsCandidate:
    provider_name: str
    source_id: str
    title: str
    artist: str | None = None
    album: str | None = None
    duration_seconds: float | None = None
    synced_lyrics: str | None = None
    plain_lyrics: str | None = None
    source_url: str | None = None
    confidence_hint: float | None = None

    @property
    def has_synced_lyrics(self) -> bool:
        return bool(self.synced_lyrics and self.synced_lyrics.strip())

    @property
    def has_plain_lyrics(self) -> bool:
        return bool(self.plain_lyrics and self.plain_lyrics.strip())

    @property
    def has_lyrics(self) -> bool:
        return self.has_synced_lyrics or self.has_plain_lyrics


class LyricsProvider(Protocol):
    provider_name: str

    def search(
        self,
        title: str,
        artist: str | None = None,
        duration_seconds: float | None = None,
    ) -> list[LyricsCandidate]:
        ...

    def get_candidate(self, candidate_id: str) -> LyricsCandidate | None:
        ...
