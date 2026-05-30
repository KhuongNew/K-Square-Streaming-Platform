from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import httpx


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.lyrics.genius_provider import GeniusProvider  # noqa: E402
from ai_lyric_system.lyrics.lrclib_provider import LRCLibProvider  # noqa: E402


class FakeResponse:
    def __init__(self, payload: Any, status_code: int = 200) -> None:
        self.payload = payload
        self.status_code = status_code

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise httpx.HTTPStatusError(
                "error",
                request=httpx.Request("GET", "https://example.test"),
                response=httpx.Response(self.status_code),
            )

    def json(self) -> Any:
        if isinstance(self.payload, Exception):
            raise self.payload
        return self.payload


class FakeClient:
    def __init__(self, response: FakeResponse | Exception) -> None:
        self.response = response
        self.calls: list[dict[str, Any]] = []

    def get(self, url: str, params: dict[str, Any] | None = None, timeout: float | None = None) -> Any:
        self.calls.append({"url": url, "params": params, "timeout": timeout})
        if isinstance(self.response, Exception):
            raise self.response
        return self.response


def test_lrclib_synced_response_maps_to_candidate() -> None:
    client = FakeClient(
        FakeResponse(
            [
                {
                    "id": 123,
                    "trackName": "Song",
                    "artistName": "Artist",
                    "albumName": "Album",
                    "duration": 180,
                    "syncedLyrics": "[00:01.00]Hello",
                    "plainLyrics": "Hello",
                }
            ]
        )
    )
    provider = LRCLibProvider(client=client, base_url="https://lrclib.test", timeout_seconds=3)

    candidates = provider.search("Song", artist="Artist", duration_seconds=180)

    assert len(candidates) == 1
    assert candidates[0].provider_name == "lrclib"
    assert candidates[0].source_id == "123"
    assert candidates[0].synced_lyrics == "[00:01.00]Hello"
    assert candidates[0].plain_lyrics == "Hello"
    assert candidates[0].source_url == "https://lrclib.test/lyrics/123"
    assert client.calls[0]["params"] == {"track_name": "Song", "artist_name": "Artist"}


def test_lrclib_plain_only_response_maps_to_candidate() -> None:
    client = FakeClient(
        FakeResponse(
            [
                {
                    "id": 456,
                    "trackName": "Plain Song",
                    "artistName": "Artist",
                    "duration": 181,
                    "plainLyrics": "Plain lyrics",
                }
            ]
        )
    )
    provider = LRCLibProvider(client=client)

    candidates = provider.search("Plain Song")

    assert len(candidates) == 1
    assert candidates[0].synced_lyrics is None
    assert candidates[0].plain_lyrics == "Plain lyrics"


def test_lrclib_http_error_returns_empty_list() -> None:
    provider = LRCLibProvider(client=FakeClient(FakeResponse({"error": "nope"}, status_code=500)))

    assert provider.search("Song") == []


def test_lrclib_network_error_returns_empty_list() -> None:
    provider = LRCLibProvider(client=FakeClient(httpx.ConnectError("network unavailable")))

    assert provider.search("Song") == []


def test_lrclib_json_error_returns_empty_list() -> None:
    provider = LRCLibProvider(client=FakeClient(FakeResponse(ValueError("bad json"))))

    assert provider.search("Song") == []


def test_genius_placeholder_returns_empty_without_token() -> None:
    provider = GeniusProvider(access_token=None)

    assert provider.search("Song", artist="Artist") == []
    assert provider.get_candidate("123") is None
