from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.api_server import main_api  # noqa: E402
from ai_lyric_system.api_server.main_api import (  # noqa: E402
    app,
    get_lyrics_planning_service,
    get_no_network_lyrics_planning_service,
)
from ai_lyric_system.audio.audio_probe import AudioProbeResult  # noqa: E402
from ai_lyric_system.lyrics.providers import LyricsCandidate  # noqa: E402
from ai_lyric_system.lyrics.route_decision import RouteType  # noqa: E402
from ai_lyric_system.orchestration.lyrics_planner import (  # noqa: E402
    EmptyLyricsProvider,
    LyricsPlanningService,
)


class FakeProvider:
    def __init__(self, candidates: list[LyricsCandidate] | None = None) -> None:
        self.candidates = candidates or []
        self.calls = []

    def search(self, title: str, artist: str | None = None, duration_seconds: float | None = None):
        self.calls.append({"title": title, "artist": artist, "duration_seconds": duration_seconds})
        return self.candidates

    def get_candidate(self, candidate_id: str) -> LyricsCandidate | None:
        return None


class FailingPlanner:
    def plan(self, request):
        raise AssertionError("normal planner should not be called")


def fake_probe(_: Path) -> AudioProbeResult:
    return AudioProbeResult(
        duration_seconds=120.0,
        sample_rate=44_100,
        channels=2,
        codec="mp3",
    )


def synced_candidate(title: str = "SAD!", artist: str | None = "XXXTENTACION") -> LyricsCandidate:
    return LyricsCandidate(
        provider_name="lrclib",
        source_id="1",
        title=title,
        artist=artist,
        duration_seconds=120.0,
        synced_lyrics="[00:01.00]Hello",
        plain_lyrics="Hello",
    )


def setup_client(monkeypatch, tmp_path: Path) -> TestClient:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    return TestClient(app)


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def override_planners(provider: FakeProvider) -> None:
    app.dependency_overrides[get_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=provider,
    )
    app.dependency_overrides[get_no_network_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=EmptyLyricsProvider(),
    )


def test_explicit_metadata_overrides_filename(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider([synced_candidate(title="Explicit Song", artist="Explicit Artist")])
    override_planners(provider)

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("Taylor Swift - Cruel Summer.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Explicit Song", "artist": "Explicit Artist"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert provider.calls[0]["title"] == "Explicit Song"
    assert provider.calls[0]["artist"] == "Explicit Artist"


def test_junk_filename_uses_no_network_planner(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    app.dependency_overrides[get_lyrics_planning_service] = lambda: FailingPlanner()
    app.dependency_overrides[get_no_network_lyrics_planning_service] = lambda: LyricsPlanningService(
        audio_probe_func=fake_probe,
        provider=EmptyLyricsProvider(),
    )

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("abc.mp3", b"fake audio", "audio/mpeg")},
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert response.json()["selected_route"] == "AI_ONLY"


def test_hash_prefixed_filename_derives_query_for_provider(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider([synced_candidate()])
    override_planners(provider)

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={
                "file": (
                    "99196d1d35614ce495e600f6beaec046_XXXTENTACION - SAD! - (320 Kbps).mp3",
                    b"fake audio",
                    "audio/mpeg",
                )
            },
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert provider.calls[0]["title"] == "SAD!"
    assert provider.calls[0]["artist"] == "XXXTENTACION"


def test_phonecert_filename_uses_cleaned_title_not_raw_filename(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider([synced_candidate(title="Phonecert", artist="10CM")])
    override_planners(provider)

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={
                "file": (
                    "[XHTDRLX3] Phonecert (폰서트) - 10CM (십센치) x Hoàng Dũng "
                    "gây ấn tượng trong lần đầu kết hợp - (320 Kbps).mp3",
                    b"fake audio",
                    "audio/mpeg",
                )
            },
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert provider.calls[0]["title"] == "Phonecert"
    assert provider.calls[0]["artist"] in {"10CM", None}
    assert "gây ấn tượng" not in provider.calls[0]["title"]


def test_filename_query_confidence_can_keep_route_below_direct_lrc(monkeypatch, tmp_path: Path) -> None:
    client = setup_client(monkeypatch, tmp_path)
    provider = FakeProvider([synced_candidate()])
    override_planners(provider)

    try:
        response = client.post(
            "/api/ai-media/lyrics/plan",
            files={"file": ("XXXTENTACION - SAD! - (320 Kbps).mp3", b"fake audio", "audio/mpeg")},
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert response.json()["selected_route"] == RouteType.ALIGN_EXTERNAL_LYRICS.value
