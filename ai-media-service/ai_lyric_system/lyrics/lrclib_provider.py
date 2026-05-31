from __future__ import annotations

from typing import Any

import httpx

from ai_lyric_system.config.settings import load_settings
from ai_lyric_system.lyrics.providers import LyricsCandidate


LRCLIB_BASE_URL = "https://lrclib.net"


class LRCLibProvider:
    provider_name = "lrclib"

    def __init__(
        self,
        *,
        base_url: str = LRCLIB_BASE_URL,
        timeout_seconds: float | None = None,
        client: Any | None = None,
    ) -> None:
        settings = load_settings()
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else settings.lrclib_timeout_seconds
        )
        self.client = client

    def search(
        self,
        title: str,
        artist: str | None = None,
        duration_seconds: float | None = None,
    ) -> list[LyricsCandidate]:
        if not title.strip():
            return []

        params: dict[str, Any] = {"track_name": title}
        if artist:
            params["artist_name"] = artist

        payload = self._get_json("/api/search", params=params)
        if not isinstance(payload, list):
            return []

        candidates = [self._candidate_from_payload(item) for item in payload if isinstance(item, dict)]
        return [candidate for candidate in candidates if candidate is not None]

    def get_candidate(self, candidate_id: str) -> LyricsCandidate | None:
        if not candidate_id:
            return None

        payload = self._get_json(f"/api/get/{candidate_id}", params=None)
        if not isinstance(payload, dict):
            return None

        return self._candidate_from_payload(payload)

    def _get_json(self, path: str, params: dict[str, Any] | None) -> Any | None:
        try:
            if self.client is not None:
                response = self.client.get(
                    f"{self.base_url}{path}",
                    params=params,
                    timeout=self.timeout_seconds,
                )
            else:
                with httpx.Client(timeout=self.timeout_seconds) as client:
                    response = client.get(f"{self.base_url}{path}", params=params)

            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError, TypeError):
            return None

    def _candidate_from_payload(self, item: dict[str, Any]) -> LyricsCandidate | None:
        title = str(item.get("trackName") or item.get("title") or "").strip()
        source_id = str(item.get("id") or item.get("source_id") or "").strip()
        if not title or not source_id:
            return None

        duration = item.get("duration")
        try:
            duration_seconds = float(duration) if duration is not None else None
        except (TypeError, ValueError):
            duration_seconds = None

        return LyricsCandidate(
            provider_name=self.provider_name,
            source_id=source_id,
            title=title,
            artist=(str(item.get("artistName")).strip() if item.get("artistName") else None),
            album=(str(item.get("albumName")).strip() if item.get("albumName") else None),
            duration_seconds=duration_seconds,
            synced_lyrics=(
                str(item.get("syncedLyrics")).strip()
                if item.get("syncedLyrics")
                else None
            ),
            plain_lyrics=(
                str(item.get("plainLyrics")).strip()
                if item.get("plainLyrics")
                else None
            ),
            source_url=f"{self.base_url}/lyrics/{source_id}",
        )
