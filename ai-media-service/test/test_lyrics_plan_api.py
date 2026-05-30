from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.api_server import main_api  # noqa: E402
from ai_lyric_system.api_server.main_api import app, get_lyrics_planning_service  # noqa: E402
from ai_lyric_system.lyrics.route_decision import RouteType  # noqa: E402
from ai_lyric_system.orchestration.lyrics_planner import (  # noqa: E402
    LyricsCandidateReport,
    LyricsPlanResult,
)


class FakePlanner:
    def __init__(self, result: LyricsPlanResult | None = None, error: Exception | None = None) -> None:
        self.result = result or make_result()
        self.error = error
        self.requests = []
        self.seen_path_exists_during_plan: bool | None = None

    def plan(self, request):
        self.requests.append(request)
        self.seen_path_exists_during_plan = request.audio_path.exists()
        if self.error is not None:
            raise self.error
        return self.result


def make_result(
    *,
    route: RouteType = RouteType.DIRECT_LRC,
    outputs: dict[str, str] | None = None,
    warnings: list[str] | None = None,
) -> LyricsPlanResult:
    candidate = LyricsCandidateReport(
        provider_name="lrclib",
        source_id="1",
        title="Song",
        artist="Artist",
        duration_seconds=120.0,
        has_synced_lyrics=True,
        has_plain_lyrics=True,
        confidence_score=0.98,
        duration_delta=0.0,
    )
    return LyricsPlanResult(
        audio_sha256="abc123",
        duration_seconds=120.0,
        candidates=[candidate],
        confidence_report=[],
        selected_route=route,
        selected_candidate=candidate if route != RouteType.AI_ONLY else None,
        outputs=outputs or {"lrc": "[00:01.00]Hello\n"},
        warnings=warnings or [],
    )


def client_with_planner(fake_planner: FakePlanner) -> TestClient:
    app.dependency_overrides[get_lyrics_planning_service] = lambda: fake_planner
    return TestClient(app)


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def test_plan_endpoint_accepts_file_upload_and_cleans_temp_file(
    monkeypatch,
    tmp_path: Path,
) -> None:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    fake_planner = FakePlanner()
    client = client_with_planner(fake_planner)
    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={
                "title": "Song",
                "artist": "Artist",
                "requested_outputs": "lrc",
                "profile": "quality",
            },
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    payload = response.json()
    assert payload["audio_sha256"] == "abc123"
    assert payload["selected_route"] == "DIRECT_LRC"
    assert payload["outputs"] == {"lrc": "[00:01.00]Hello\n"}
    assert fake_planner.seen_path_exists_during_plan is True
    assert fake_planner.requests[0].audio_path.exists() is False
    assert fake_planner.requests[0].requested_outputs == ["lrc"]


def test_plan_endpoint_accepts_existing_audio_path(tmp_path: Path) -> None:
    audio_path = tmp_path / "existing.mp3"
    audio_path.write_bytes(b"fake audio")
    fake_planner = FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={}))
    client = client_with_planner(fake_planner)
    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            data={"audio_path": str(audio_path), "title": "Song"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    payload = response.json()
    assert payload["selected_route"] == "AI_ONLY"
    assert audio_path.exists()
    assert fake_planner.requests[0].audio_path == audio_path.resolve()


def test_plan_endpoint_requires_file_or_audio_path() -> None:
    client = TestClient(app)

    response = client.post("/api/ai-media/lyrics/plan", data={"title": "Song"})

    assert response.status_code == 400
    assert response.json()["detail"] == "Provide either file upload or audio_path"


def test_plan_endpoint_returns_direct_lrc_outputs_from_fake_planner(
    monkeypatch,
    tmp_path: Path,
) -> None:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    fake_planner = FakePlanner(
        make_result(
            outputs={
                "srt": "1\n00:00:01,000 --> 00:00:02,000\nHello\n",
                "vtt": "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n",
            }
        )
    )
    client = client_with_planner(fake_planner)
    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt,vtt"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert set(response.json()["outputs"]) == {"srt", "vtt"}


def test_plan_endpoint_returns_controlled_error_when_planner_fails(
    monkeypatch,
    tmp_path: Path,
) -> None:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    fake_planner = FakePlanner(error=RuntimeError("probe failed"))
    client = client_with_planner(fake_planner)
    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 500
    assert response.json()["detail"] == "Lyrics planning failed: probe failed"
    assert fake_planner.requests[0].audio_path.exists() is False


def test_transcribe_route_still_exists() -> None:
    paths = {route.path for route in app.routes if hasattr(route, "path")}

    assert "/api/transcribe" in paths
    assert "/api/ai-media/lyrics/plan" in paths
