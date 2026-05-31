from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from urllib import parse


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

SCRIPT_DIR = SERVICE_ROOT / "scripts"
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import manual_plan_lrclib  # noqa: E402


class FakeResponse:
    def __init__(self, payload: dict) -> None:
        self.payload = payload

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None

    def read(self) -> bytes:
        return json.dumps(self.payload).encode("utf-8")


class FakeUrlOpen:
    def __init__(self, payload: dict) -> None:
        self.payload = payload
        self.calls = []

    def __call__(self, http_request, timeout: float):
        self.calls.append({"request": http_request, "timeout": timeout})
        return FakeResponse(self.payload)


def test_build_form_payload_includes_defaults() -> None:
    payload = manual_plan_lrclib.build_form_payload(
        argparse.Namespace(
            audio_path="input/test.mp3",
            title="Song",
            artist=None,
            requested_outputs=manual_plan_lrclib.DEFAULT_REQUESTED_OUTPUTS,
        )
    )

    decoded = parse.parse_qs(payload.decode("utf-8"))
    assert decoded["audio_path"] == ["input/test.mp3"]
    assert decoded["title"] == ["Song"]
    assert decoded["requested_outputs"] == ["srt,vtt,lrc,json"]
    assert decoded["profile"] == ["quality"]
    assert "artist" not in decoded


def test_build_form_payload_includes_artist_when_present() -> None:
    payload = manual_plan_lrclib.build_form_payload(
        argparse.Namespace(
            audio_path="input/test.mp3",
            title="Song",
            artist="Artist",
            requested_outputs="lrc",
        )
    )

    decoded = parse.parse_qs(payload.decode("utf-8"))
    assert decoded["artist"] == ["Artist"]


def test_call_planning_api_uses_form_request_without_upload() -> None:
    fake_urlopen = FakeUrlOpen({"selected_route": "AI_ONLY", "outputs": {}})

    result = manual_plan_lrclib.call_planning_api(
        api_url="http://example.test/plan",
        payload=b"audio_path=input%2Ftest.mp3&title=Song",
        timeout=5,
        opener=fake_urlopen,
    )

    assert result["selected_route"] == "AI_ONLY"
    call = fake_urlopen.calls[0]
    assert call["timeout"] == 5
    assert call["request"].full_url == "http://example.test/plan"
    assert call["request"].headers["Content-type"] == "application/x-www-form-urlencoded"


def test_summarize_direct_lrc_outputs() -> None:
    summary = manual_plan_lrclib.summarize_response(
        {
            "selected_route": "DIRECT_LRC",
            "duration_seconds": 120.0,
            "selected_candidate": {"artist": "Artist", "title": "Song"},
            "outputs": {"srt": "...", "vtt": "...", "lrc": "...", "json": "..."},
            "warnings": [],
        }
    )

    assert "selected_route: DIRECT_LRC" in summary
    assert "selected_candidate: Artist - Song" in summary
    assert "output_keys: json, lrc, srt, vtt" in summary


def test_summarize_non_direct_route() -> None:
    summary = manual_plan_lrclib.summarize_response(
        {
            "selected_route": "ALIGN_EXTERNAL_LYRICS",
            "duration_seconds": 120.0,
            "selected_candidate": None,
            "outputs": {},
            "warnings": ["needs alignment"],
        }
    )

    assert "selected_route: ALIGN_EXTERNAL_LYRICS" in summary
    assert "output_keys: -" in summary
    assert "warnings: needs alignment" in summary
