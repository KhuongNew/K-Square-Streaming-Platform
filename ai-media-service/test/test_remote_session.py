from __future__ import annotations

import json
from pathlib import Path
import sys
import threading
import time
import urllib.error
import urllib.request
import wave

import pytest
from fastapi.testclient import TestClient


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.api_server import main_api  # noqa: E402
from ai_lyric_system.api_server.lyrics_jobs import InMemoryLyricsJobStore  # noqa: E402
from ai_lyric_system.database.job_metadata import LyricsJobMetadataStore  # noqa: E402
from ai_lyric_system.database.lyrics_preview_state import LyricsPreviewStateStore  # noqa: E402
from ai_lyric_system.lyrics.lrclib_provider import LRCLibProvider  # noqa: E402
from ai_lyric_system.lyrics.providers import LyricsCandidate  # noqa: E402
from ai_lyric_system.orchestration.lyrics_planner import LyricsPlanningService  # noqa: E402
from ai_lyric_system.remote_session import (  # noqa: E402
    RemoteSessionClient,
    RemoteSessionConfigStore,
    RemoteSessionWhisperTimelineProvider,
    validate_session_key,
    validate_session_url,
)
from ai_lyric_system.remote_session.server import (  # noqa: E402
    RemoteSessionServer,
    RemoteSessionService,
)
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402


VALID_KEY = "kSquare_Session_Key_For_Tests_1234567890"


def _write_wav(path: Path, seconds: float = 2.0) -> Path:
    sample_rate = 16000
    frames = int(sample_rate * seconds)
    with wave.open(str(path), "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(b"\x00\x00" * frames)
    return path


def _start_test_server(tmp_path: Path, runner):
    service = RemoteSessionService(
        tmp_path / "remote_session_work",
        VALID_KEY,
        runner=runner,
        platform="kaggle-test",
    )
    server = RemoteSessionServer(service, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_port}"
    return service, server, thread, url


def _stop_test_server(service: RemoteSessionService, server: RemoteSessionServer, thread: threading.Thread) -> None:
    server.shutdown()
    server.server_close()
    service.close()
    thread.join(timeout=2)


def test_session_url_and_key_validation() -> None:
    assert (
        validate_session_url("https://demo-tunnel-123.trycloudflare.com/")
        == "https://demo-tunnel-123.trycloudflare.com"
    )
    for bad in (
        "http://demo.trycloudflare.com",
        "http://mysql:3306",
        "https://evil.example.com",
        "https://demo.trycloudflare.com/v1?x=1",
        "http://127.0.0.1:8765",
    ):
        with pytest.raises(ValueError):
            validate_session_url(bad, allow_loopback=False)

    assert validate_session_url("http://127.0.0.1:8765/", allow_loopback=True) == "http://127.0.0.1:8765"
    assert validate_session_key(VALID_KEY) == VALID_KEY
    for bad_key in ("short", "has space " + "a" * 30, "bad$char" + "a" * 30):
        with pytest.raises(ValueError):
            validate_session_key(bad_key)


def test_config_store_never_exposes_key_in_public_status() -> None:
    store = RemoteSessionConfigStore()
    store.clear()
    assert store.is_configured() is False

    status = store.update(
        session_url="https://abc-123.trycloudflare.com",
        session_key=VALID_KEY,
        whisper_model="large-v3",
        enable_demucs=True,
    )
    assert status["configured"] is True
    assert status["has_key"] is True
    assert status["whisper_model"] == "large-v3"
    assert status["enable_demucs"] is True
    assert VALID_KEY not in json.dumps(status)

    cleared = store.clear()
    assert cleared["configured"] is False
    assert cleared["has_key"] is False


def test_remote_session_loopback_e2e_ai_only_align_and_direct_lrc(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    runner_calls: list[dict] = []

    def fake_runner(audio_path: Path, spec: dict, progress_cb):
        runner_calls.append({"size": audio_path.stat().st_size, "spec": spec})
        progress_cb(60, "transcribing")
        return {
            "segments": [
                {
                    "start": 0.0,
                    "end": 1.8,
                    "text": "hello world sing again",
                    "words": [
                        {"word": "hello", "start": 0.0, "end": 0.4, "probability": 0.99},
                        {"word": "world", "start": 0.4, "end": 0.8, "probability": 0.99},
                        {"word": "sing", "start": 1.0, "end": 1.4, "probability": 0.99},
                        {"word": "again", "start": 1.4, "end": 1.8, "probability": 0.99},
                    ],
                }
            ],
            "language": "en",
            "duration": 2.0,
            "used_demucs": False,
            "model": spec["whisper_model"],
            "warnings": [],
        }

    service, server, thread, url = _start_test_server(tmp_path, fake_runner)
    try:
        # Wrong Bearer key must return 401
        req = urllib.request.Request(
            f"{url}/v1/health",
            headers={"Authorization": "Bearer wrong_key_12345678901234567890123456"},
        )
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(req, timeout=5)
        assert exc_info.value.code == 401
        exc_info.value.close()

        monkeypatch.setenv("REMOTE_AI_ENABLED", "true")
        monkeypatch.setenv("REMOTE_AI_ALLOW_LOOPBACK", "true")
        monkeypatch.setenv("REMOTE_AI_POLL_INTERVAL_SECONDS", "0.05")

        store = RemoteSessionConfigStore()
        store.update(
            session_url=url,
            session_key=VALID_KEY,
            whisper_model="medium",
            enable_demucs=False,
            allow_loopback=True,
        )
        provider = RemoteSessionWhisperTimelineProvider(store)
        audio_file = _write_wav(tmp_path / "demo_song.wav", seconds=2.0)

        job_store = InMemoryLyricsJobStore()
        metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")
        storage = OutputStorage(tmp_path / "outputs")
        preview_store = LyricsPreviewStateStore(tmp_path / "preview.db")

        # 1. AI_ONLY -> delegates to RemoteSessionServer and generates LRC/SRT/VTT/JSON
        class EmptyProvider:
            provider_name = "empty"

            def search(self, *args, **kwargs):
                return []

        ai_only_res = main_api.execute_lyrics_job_payload(
            {
                "task_id": "task_ai_only_01",
                "audio_path": str(audio_file),
                "title": "Unknown Track",
                "requested_outputs": "lrc,srt,vtt,json",
            },
            planner=LyricsPlanningService(provider=EmptyProvider()),
            no_network_planner=LyricsPlanningService(provider=EmptyProvider()),
            job_store=job_store,
            storage=storage,
            metadata_store=metadata_store,
            timeline_provider=provider,
            preview_store=preview_store,
        )
        assert ai_only_res["status"] == "COMPLETED"
        assert ai_only_res["route"] == "AI_ONLY"
        assert set(ai_only_res["output_files"]) == {"lrc", "srt", "vtt", "json"}
        assert len(runner_calls) == 1

        # 2. ALIGN_EXTERNAL_LYRICS with synced_lyrics ONLY (plain_lyrics=None) -> strips LRC & aligns via remote!
        class SyncedLowConfidenceProvider:
            provider_name = "lrclib"

            def search(self, *args, **kwargs):
                return [
                    LyricsCandidate(
                        provider_name="lrclib",
                        source_id="99",
                        title="Different Title Variant",
                        artist="Another",
                        duration_seconds=2.0,
                        synced_lyrics="[00:00.10]hello world\n[00:01.00]sing again",
                        plain_lyrics=None,
                    )
                ]

        align_res = main_api.execute_lyrics_job_payload(
            {
                "task_id": "task_align_01",
                "audio_path": str(audio_file),
                "title": "Unknown Track",
                "requested_outputs": "lrc,json",
            },
            planner=LyricsPlanningService(provider=SyncedLowConfidenceProvider()),
            no_network_planner=LyricsPlanningService(provider=EmptyProvider()),
            job_store=job_store,
            storage=storage,
            metadata_store=metadata_store,
            timeline_provider=provider,
            preview_store=preview_store,
        )
        assert align_res["status"] == "COMPLETED"
        assert align_res["route"] == "ALIGN_EXTERNAL_LYRICS"
        assert set(align_res["output_files"]) == {"lrc", "json"}
        assert len(runner_calls) == 2

        # 3. DIRECT_LRC -> finishes locally WITHOUT touching remote session server
        class HighConfidenceSyncedProvider:
            provider_name = "lrclib"

            def search(self, *args, **kwargs):
                return [
                    LyricsCandidate(
                        provider_name="lrclib",
                        source_id="100",
                        title="Perfect Song",
                        artist="Exact Artist",
                        duration_seconds=2.0,
                        synced_lyrics="[00:00.10]hello world\n[00:01.00]sing again",
                        plain_lyrics="hello world\nsing again",
                    )
                ]

        direct_res = main_api.execute_lyrics_job_payload(
            {
                "task_id": "task_direct_01",
                "audio_path": str(audio_file),
                "title": "Perfect Song",
                "artist": "Exact Artist",
                "requested_outputs": "lrc,srt,vtt,json",
            },
            planner=LyricsPlanningService(provider=HighConfidenceSyncedProvider()),
            no_network_planner=LyricsPlanningService(provider=EmptyProvider()),
            job_store=job_store,
            storage=storage,
            metadata_store=metadata_store,
            timeline_provider=provider,
            preview_store=preview_store,
        )
        assert direct_res["status"] == "COMPLETED"
        assert direct_res["route"] == "DIRECT_LRC"
        assert len(runner_calls) == 2  # Still 2 — remote GPU server was NOT called!
    finally:
        _stop_test_server(service, server, thread)


def test_remote_session_admin_endpoints_and_inprocess_async(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    def fake_runner(audio_path: Path, spec: dict, progress_cb):
        return {
            "segments": [
                {
                    "start": 0.0,
                    "end": 1.2,
                    "text": "async remote lyrics",
                    "words": [
                        {"word": "async", "start": 0.0, "end": 0.4, "probability": 0.98},
                        {"word": "remote", "start": 0.4, "end": 0.8, "probability": 0.98},
                        {"word": "lyrics", "start": 0.8, "end": 1.2, "probability": 0.98},
                    ],
                }
            ],
            "language": "en",
            "duration": 1.5,
            "used_demucs": False,
            "model": spec["whisper_model"],
            "warnings": [],
        }

    service, server, thread, url = _start_test_server(tmp_path, fake_runner)
    store = RemoteSessionConfigStore()
    store.clear()
    job_store = InMemoryLyricsJobStore()
    metadata_store = LyricsJobMetadataStore(tmp_path / "async_jobs.db")
    storage = OutputStorage(tmp_path / "async_outputs")
    preview_store = LyricsPreviewStateStore(tmp_path / "async_preview.db")

    class OfflineRedis:
        def get(self, task_id):
            return None

        def save(self, metadata):
            return False

    class EmptyProvider:
        provider_name = "empty"

        def search(self, *args, **kwargs):
            return []

    monkeypatch.setenv("AI_MEDIA_INTERNAL_SECRET", "test-secret")
    monkeypatch.setenv("REMOTE_AI_ENABLED", "true")
    monkeypatch.setenv("REMOTE_AI_ALLOW_LOOPBACK", "true")
    monkeypatch.setenv("REMOTE_AI_POLL_INTERVAL_SECONDS", "0.05")
    monkeypatch.setenv("AI_ASYNC_BACKEND", "inprocess")

    main_api.app.dependency_overrides[main_api.get_remote_session_store] = lambda: store
    main_api.app.dependency_overrides[main_api.get_lyrics_job_store] = lambda: job_store
    main_api.app.dependency_overrides[main_api.get_job_metadata_store] = lambda: metadata_store
    main_api.app.dependency_overrides[main_api.get_output_storage] = lambda: storage
    main_api.app.dependency_overrides[main_api.get_lyrics_preview_state_store] = lambda: preview_store
    main_api.app.dependency_overrides[main_api.get_redis_job_state_store] = lambda: OfflineRedis()
    main_api.app.dependency_overrides[main_api.get_lyrics_planning_service] = lambda: LyricsPlanningService(provider=EmptyProvider())
    main_api.app.dependency_overrides[main_api.get_whisper_timeline_provider] = lambda: RemoteSessionWhisperTimelineProvider(store)

    client = TestClient(main_api.app)
    try:
        # Unauthenticated remote-session endpoint must return 401
        unauth = client.get("/api/ai-media/remote-session")
        assert unauth.status_code == 401

        headers = {"x-ai-media-secret": "test-secret"}
        updated = client.put(
            "/api/ai-media/remote-session",
            headers=headers,
            json={
                "session_url": url,
                "session_key": VALID_KEY,
                "whisper_model": "medium",
                "enable_demucs": False,
            },
        )
        assert updated.status_code == 200
        assert updated.json()["configured"] is True
        assert VALID_KEY not in updated.text

        tested = client.post("/api/ai-media/remote-session/test", headers=headers, json={})
        assert tested.status_code == 200
        assert tested.json()["ok"] is True
        assert tested.json()["health"]["platform"] == "kaggle-test"

        audio_path = _write_wav(tmp_path / "upload.wav", seconds=1.5)
        with audio_path.open("rb") as f:
            created = client.post(
                "/api/ai-media/lyrics/jobs",
                files={"file": ("upload.wav", f, "audio/wav")},
                data={"title": "Async Test", "requested_outputs": "lrc,json", "async_mode": "true"},
            )
        assert created.status_code == 202
        task_id = created.json()["task_id"]

        # Poll until completed via in-process executor (verifying metadata_store beats stale job_store)
        deadline = time.monotonic() + 10.0
        final_status = None
        while time.monotonic() < deadline:
            st = client.get(f"/api/ai-media/lyrics/jobs/{task_id}")
            assert st.status_code == 200
            final_status = st.json()
            if final_status["status"] in {"COMPLETED", "FAILED"}:
                break
            time.sleep(0.05)

        assert final_status is not None
        assert final_status["status"] == "COMPLETED"
        assert final_status["route"] == "AI_ONLY"
        dl = client.get(f"/api/ai-media/lyrics/jobs/{task_id}/outputs/lrc")
        assert dl.status_code == 200
        assert "async remote lyrics" in dl.text

        cleared = client.delete("/api/ai-media/remote-session", headers=headers)
        assert cleared.status_code == 200
        assert cleared.json()["configured"] is False
    finally:
        main_api.app.dependency_overrides.clear()
        _stop_test_server(service, server, thread)


def test_lrclib_provider_cleans_noisy_title_and_falls_back(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[dict] = []

    class SequenceClient:
        def get(self, url, params=None, timeout=None):
            calls.append(params)

            class Resp:
                def __init__(self, data):
                    self._data = data

                def raise_for_status(self):
                    return None

                def json(self):
                    return self._data

            if params == {"track_name": "Nơi Này Có Anh (Official MV)", "artist_name": "Sơn Tùng M-TP"}:
                return Resp([])
            if params == {"track_name": "Nơi Này Có Anh", "artist_name": "Sơn Tùng M-TP"}:
                return Resp(
                    [
                        {
                            "id": 777,
                            "trackName": "Nơi Này Có Anh",
                            "artistName": "Sơn Tùng M-TP",
                            "duration": 260,
                            "syncedLyrics": "[00:10.00]Em là ai",
                        }
                    ]
                )
            return Resp([])

    provider = LRCLibProvider(client=SequenceClient())
    results = provider.search("Nơi Này Có Anh (Official MV)", artist="Sơn Tùng M-TP")
    assert len(results) == 1
    assert results[0].source_id == "777"
    assert len(calls) == 2


def test_notebook_builder_compiles_both_platforms(tmp_path: Path) -> None:
    sys.path.insert(0, str(SERVICE_ROOT / "scripts"))
    import build_remote_session_notebooks as builder

    paths = builder.build_all(tmp_path)
    assert len(paths) == 2
    for path in paths:
        assert path.is_file()
        doc = json.loads(path.read_text(encoding="utf-8"))
        code_cells = [c for c in doc["cells"] if c["cell_type"] == "code"]
        assert len(code_cells) == 5
        for cell in code_cells:
            compile("".join(cell["source"]), path.name, "exec")
