from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.api_server import main_api  # noqa: E402
from ai_lyric_system.api_server.lyrics_jobs import InMemoryLyricsJobStore  # noqa: E402
from ai_lyric_system.api_server.main_api import (  # noqa: E402
    app,
    get_job_metadata_store,
    get_lyrics_job_store,
    get_lyrics_planning_service,
    get_no_network_lyrics_planning_service,
    get_output_storage,
)
from ai_lyric_system.audio.audio_probe import AudioProbeResult  # noqa: E402
from ai_lyric_system.database.job_metadata import LyricsJobMetadataStore  # noqa: E402
from ai_lyric_system.lyrics.providers import LyricsCandidate  # noqa: E402
from ai_lyric_system.orchestration.lyrics_planner import (  # noqa: E402
    EmptyLyricsProvider,
    LyricsPlanningService,
)
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402


class FakeProvider:
    def __init__(self, candidates: list[LyricsCandidate] | None = None, error: Exception | None = None) -> None:
        self.candidates = candidates or []
        self.error = error
        self.search_count = 0

    def search(
        self,
        title: str,
        artist: str | None = None,
        duration_seconds: float | None = None,
    ) -> list[LyricsCandidate]:
        self.search_count += 1
        if self.error is not None:
            raise self.error
        return self.candidates

    def get_candidate(self, candidate_id: str) -> LyricsCandidate | None:
        return None


class FailingPlanner:
    def plan(self, request):
        raise AssertionError("metadata guard should not call normal planner")


def fake_probe(_: Path) -> AudioProbeResult:
    return AudioProbeResult(
        duration_seconds=120.0,
        sample_rate=44_100,
        channels=2,
        codec="mp3",
    )


def synced_candidate() -> LyricsCandidate:
    return LyricsCandidate(
        provider_name="lrclib",
        source_id="1",
        title="Song",
        artist="Artist",
        duration_seconds=120.0,
        synced_lyrics="[00:01.00]Hello world\n[00:03.00]Sing again",
        plain_lyrics="Hello world\nSing again",
    )


def plain_candidate() -> LyricsCandidate:
    return LyricsCandidate(
        provider_name="lrclib",
        source_id="2",
        title="Song",
        artist="Artist",
        duration_seconds=120.0,
        synced_lyrics=None,
        plain_lyrics="Hello world",
    )


def setup_client(monkeypatch, tmp_path: Path) -> TestClient:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    job_store = InMemoryLyricsJobStore()
    app.dependency_overrides[get_lyrics_job_store] = lambda: job_store
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(
        base_output_dir=tmp_path / "outputs"
    )
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(
        tmp_path / "jobs.db"
    )
    return TestClient(app)


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def test_no_title_or_artist_uses_no_network_planner(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    app.dependency_overrides[get_lyrics_planning_service] = lambda: FailingPlanner()
    app.dependency_overrides[get_no_network_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=EmptyLyricsProvider(),
    )

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert response.json()["selected_route"] == "AI_ONLY"
    assert response.json()["candidates"] == []
    assert response.json()["outputs"] == {}


def test_title_path_can_return_direct_lrc_outputs_with_fake_provider(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider([synced_candidate()])
    app.dependency_overrides[get_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=provider,
    )
    app.dependency_overrides[get_no_network_lyrics_planning_service] = lambda: FailingPlanner()

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "artist": "Artist", "requested_outputs": "srt,vtt,lrc,json"},
        )
    finally:
        clear_overrides()

    payload = response.json()
    assert response.status_code == 200
    assert provider.search_count == 1
    assert payload["selected_route"] == "DIRECT_LRC"
    assert set(payload["outputs"]) == {"srt", "vtt", "lrc", "json"}


def test_plain_only_provider_returns_alignment_route(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider([plain_candidate()])
    app.dependency_overrides[get_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=provider,
    )

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "artist": "Artist"},
        )
    finally:
        clear_overrides()

    payload = response.json()
    assert response.status_code == 200
    assert payload["selected_route"] == "ALIGN_EXTERNAL_LYRICS"
    assert payload["outputs"] == {}


def test_provider_failure_returns_ai_only_warning(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider(error=RuntimeError("provider down"))
    app.dependency_overrides[get_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=provider,
    )

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "artist": "Artist"},
        )
    finally:
        clear_overrides()

    payload = response.json()
    assert response.status_code == 200
    assert payload["selected_route"] == "AI_ONLY"
    assert payload["warnings"] == ["lyrics provider failed: provider down"]


def test_job_endpoint_uses_same_direct_lrc_wiring(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider([synced_candidate()])
    app.dependency_overrides[get_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=provider,
    )

    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "artist": "Artist", "requested_outputs": "lrc"},
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result")
    finally:
        clear_overrides()

    assert created["status"] == "COMPLETED"
    assert created["route"] == "DIRECT_LRC"
    assert result.status_code == 200
    assert result.json()["outputs"].keys() == {"lrc"}


def test_transcribe_route_still_exists() -> None:
    paths = {route.path for route in app.routes if hasattr(route, "path")}

    assert "/api/transcribe" in paths
