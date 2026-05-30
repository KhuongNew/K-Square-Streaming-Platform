from __future__ import annotations

from ai_lyric_system.config.settings import load_settings
from ai_lyric_system.lyrics.providers import LyricsCandidate


class GeniusProvider:
    provider_name = "genius"

    def __init__(self, access_token: str | None = None) -> None:
        settings = load_settings()
        self.access_token = access_token if access_token is not None else settings.genius_access_token

    def search(
        self,
        title: str,
        artist: str | None = None,
        duration_seconds: float | None = None,
    ) -> list[LyricsCandidate]:
        if not self.access_token:
            return []
        return []

    def get_candidate(self, candidate_id: str) -> LyricsCandidate | None:
        return None
