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
    get_output_storage,
    get_whisper_timeline_provider,
)
from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord  # noqa: E402
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402
from ai_lyric_system.database.job_metadata import LyricsJobMetadataStore  # noqa: E402
from ai_lyric_system.database.job_metadata import LyricsJobMetadata  # noqa: E402
from ai_lyric_system.lyrics.route_decision import RouteType  # noqa: E402
from ai_lyric_system.orchestration.lyrics_planner import (  # noqa: E402
    LyricsCandidateReport,
    LyricsPlanResult,
)
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402


class FakePlanner:
    def __init__(self, result: LyricsPlanResult | None = None, error: Exception | None = None) -> None:
        self.result = result or make_result()
        self.error = error
        self.requests = []

    def plan(self, request):
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        return self.result


class FakeTimelineProvider:
    def __init__(
        self,
        timeline: WhisperWordTimeline | None,
        *,
        error: Exception | None = None,
    ) -> None:
        self.timeline = timeline
        self.error = error
        self.calls = []

    def get_timeline(self, audio_path: Path, *, task_id: str, context):
        self.calls.append({"audio_path": audio_path, "task_id": task_id, "context": context})
        if self.error is not None:
            raise self.error
        return self.timeline


def timeline(
    words: list[tuple[str, float, float]],
    *,
    has_word_timestamps: bool = True,
) -> WhisperWordTimeline:
    return WhisperWordTimeline(
        words=[
            NormalizedWhisperWord(
                index=index,
                word_original=word,
                word_normalized=word.casefold(),
                start=start,
                end=end,
                probability=0.9,
            )
            for index, (word, start, end) in enumerate(words)
        ],
        has_word_timestamps=has_word_timestamps,
    )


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
        confidence_score=0.97,
        duration_delta=0.0,
    )
    return LyricsPlanResult(
        audio_sha256="abc123",
        duration_seconds=120.0,
        candidates=[candidate] if route != RouteType.AI_ONLY else [],
        confidence_report=[],
        selected_route=route,
        selected_candidate=candidate if route != RouteType.AI_ONLY else None,
        outputs=outputs or ({"lrc": "[00:01.00]Hello\n"} if route == RouteType.DIRECT_LRC else {}),
        warnings=warnings or [],
    )


def setup_client(
    monkeypatch,
    tmp_path: Path,
    fake_planner: FakePlanner,
    job_store: InMemoryLyricsJobStore | None = None,
    timeline_provider: FakeTimelineProvider | None = None,
) -> tuple[TestClient, InMemoryLyricsJobStore, LyricsJobMetadataStore]:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    store = job_store or InMemoryLyricsJobStore()
    output_storage = OutputStorage(base_output_dir=tmp_path / "outputs")
    metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    app.dependency_overrides[get_lyrics_planning_service] = lambda: fake_planner
    app.dependency_overrides[get_lyrics_job_store] = lambda: store
    app.dependency_overrides[get_output_storage] = lambda: output_storage
    app.dependency_overrides[get_job_metadata_store] = lambda: metadata_store
    if timeline_provider is not None:
        app.dependency_overrides[get_whisper_timeline_provider] = lambda: timeline_provider
    return TestClient(app), store, metadata_store


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def test_job_creation_returns_task_id(monkeypatch, tmp_path: Path) -> None:
    client, _, _ = setup_client(monkeypatch, tmp_path, FakePlanner())
    try:
        response = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 202
    payload = response.json()
    assert payload["task_id"]
    assert payload["status"] == "COMPLETED"
    assert payload["progress"] == 100
    assert payload["route"] == "DIRECT_LRC"


def test_job_status_returns_route_and_progress(monkeypatch, tmp_path: Path) -> None:
    client, _, _ = setup_client(monkeypatch, tmp_path, FakePlanner())
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song"},
        ).json()
        response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}")
    finally:
        clear_overrides()

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "COMPLETED"
    assert payload["progress"] == 100
    assert payload["current_stage"] == "subtitle_done"
    assert payload["route"] == "DIRECT_LRC"
    assert payload["confidence_score"] == 0.97


def test_job_result_returns_direct_lrc_outputs(monkeypatch, tmp_path: Path) -> None:
    client, _, metadata_store = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(outputs={"srt": "1\n00:00:01,000 --> 00:00:02,000\nHello\n"})),
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
        response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result")
    finally:
        clear_overrides()

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "COMPLETED"
    assert payload["selected_route"] == "DIRECT_LRC"
    assert payload["outputs"] == {"srt": "1\n00:00:01,000 --> 00:00:02,000\nHello\n"}
    assert payload["output_files"] == {
        "srt": f"outputs/{created['task_id']}/result.srt",
    }
    output_file = tmp_path / "outputs" / created["task_id"] / "result.srt"
    assert output_file.read_text(encoding="utf-8") == "1\n00:00:01,000 --> 00:00:02,000\nHello\n"
    metadata = metadata_store.get(created["task_id"])
    assert metadata is not None
    assert metadata.output_files == {"srt": f"outputs/{created['task_id']}/result.srt"}
    assert "Hello" not in str(metadata.output_files)


def test_job_persists_cleaned_direct_lrc_output(monkeypatch, tmp_path: Path) -> None:
    cleaned_output = "1\n00:00:02,000 --> 00:00:03,400\nWell you only need the light low\n"
    client, _, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(outputs={"srt": cleaned_output})),
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
        response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result")
    finally:
        clear_overrides()

    assert response.json()["outputs"]["srt"] == cleaned_output
    output_file = tmp_path / "outputs" / created["task_id"] / "result.srt"
    assert output_file.read_text(encoding="utf-8") == cleaned_output


def test_ai_only_job_status_and_result(monkeypatch, tmp_path: Path) -> None:
    client, _, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={})),
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song"},
        ).json()
        status_response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}")
        result_response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result")
    finally:
        clear_overrides()

    assert status_response.json()["route"] == "AI_ONLY"
    assert result_response.status_code == 200
    assert result_response.json()["selected_route"] == "AI_ONLY"
    assert result_response.json()["outputs"] == {}
    assert result_response.json()["output_files"] == {}
    assert status_response.json()["artifacts_available"] is False
    assert status_response.json()["output_status"] == "NOT_GENERATED"
    assert result_response.json()["artifacts_available"] is False
    assert result_response.json()["output_status"] == "NOT_GENERATED"
    assert not any((tmp_path / "outputs").glob("**/*")) if (tmp_path / "outputs").exists() else True


def test_ai_only_job_with_fake_timeline_creates_outputs_and_metadata(
    monkeypatch,
    tmp_path: Path,
) -> None:
    provider = FakeTimelineProvider(
        timeline(
            [
                ("Hello", 0.0, 0.3),
                ("world.", 0.3, 0.8),
                ("Sing", 1.5, 1.8),
                ("again", 1.8, 2.2),
            ]
        )
    )
    client, _, metadata_store = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={})),
        timeline_provider=provider,
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt,vtt,lrc,json"},
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result").json()
        download = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/outputs/srt")
    finally:
        clear_overrides()

    assert len(provider.calls) == 1
    assert created["status"] == "COMPLETED"
    assert created["route"] == "AI_ONLY"
    assert created["low_confidence"] is False
    assert set(created["output_files"]) == {"srt", "vtt", "lrc", "json"}
    assert created["artifacts_available"] is True
    assert created["output_status"] == "AVAILABLE"
    assert created["output_warning"] is None
    assert set(result["outputs"]) == {"srt", "vtt", "lrc", "json"}
    assert result["output_files"] == created["output_files"]
    assert download.status_code == 200
    assert "Hello world" in download.text
    metadata = metadata_store.get(created["task_id"])
    assert metadata is not None
    assert metadata.selected_route == "AI_ONLY"
    assert metadata.output_files == created["output_files"]
    assert "Hello world" not in str(metadata.output_files)


def test_ai_only_job_unavailable_provider_returns_controlled_warning(
    monkeypatch,
    tmp_path: Path,
) -> None:
    client, _, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={})),
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result").json()
    finally:
        clear_overrides()

    assert created["status"] == "COMPLETED"
    assert created["route"] == "AI_ONLY"
    assert created["low_confidence"] is True
    assert created["output_files"] == {}
    assert created["artifacts_available"] is False
    assert created["output_status"] == "NOT_GENERATED"
    assert "provider is not configured" in created["output_warning"]
    assert result["outputs"] == {}
    assert "provider is not configured" in " ".join(result["alignment_warnings"])


def test_ai_only_job_segment_only_timeline_is_low_confidence(
    monkeypatch,
    tmp_path: Path,
) -> None:
    provider = FakeTimelineProvider(
        timeline(
            [("coarse", 0.0, 0.5), ("timing", 0.5, 1.0)],
            has_word_timestamps=False,
        )
    )
    client, _, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={})),
        timeline_provider=provider,
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "json"},
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result").json()
    finally:
        clear_overrides()

    assert created["low_confidence"] is True
    assert created["output_files"] == {"json": f"outputs/{created['task_id']}/result.json"}
    assert result["outputs"]["json"]
    assert "coarse segment timestamps" in " ".join(result["alignment_warnings"])


def test_ai_only_job_provider_exception_path_does_not_crash(
    monkeypatch,
    tmp_path: Path,
) -> None:
    provider = FakeTimelineProvider(None, error=RuntimeError("timeline failed"))
    client, _, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={})),
        timeline_provider=provider,
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
    finally:
        clear_overrides()

    assert created["status"] == "COMPLETED"
    assert created["low_confidence"] is True
    assert created["output_files"] == {}
    assert "AI_ONLY timeline provider failed: timeline failed" in created["alignment_warnings"]


def test_ai_only_job_empty_timeline_does_not_persist_outputs(
    monkeypatch,
    tmp_path: Path,
) -> None:
    provider = FakeTimelineProvider(
        WhisperWordTimeline(words=[], has_word_timestamps=True)
    )
    client, _, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={})),
        timeline_provider=provider,
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result").json()
    finally:
        clear_overrides()

    assert created["low_confidence"] is True
    assert created["output_files"] == {}
    assert result["outputs"] == {}
    assert "did not produce usable subtitle lines" in " ".join(result["alignment_warnings"])


def test_missing_file_or_path_returns_400(monkeypatch, tmp_path: Path) -> None:
    client, _, _ = setup_client(monkeypatch, tmp_path, FakePlanner())
    try:
        response = client.post("/api/ai-media/lyrics/jobs", data={"title": "Song"})
    finally:
        clear_overrides()

    assert response.status_code == 400
    assert response.json()["detail"] == "Provide either file upload or audio_path"


def test_nonexistent_audio_path_returns_400(monkeypatch, tmp_path: Path) -> None:
    client, _, _ = setup_client(monkeypatch, tmp_path, FakePlanner())
    try:
        response = client.post(
            "/api/ai-media/lyrics/jobs",
            data={"audio_path": str(tmp_path / "missing.mp3")},
        )
    finally:
        clear_overrides()

    assert response.status_code == 400
    assert response.json()["detail"] == "audio_path is outside the managed AI input directory"


def test_failed_job_is_stored_and_result_returns_409(monkeypatch, tmp_path: Path) -> None:
    client, _, metadata_store = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(error=RuntimeError("planner failed")),
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song"},
        ).json()
        status_response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}")
        result_response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result")
    finally:
        clear_overrides()

    assert created["status"] == "FAILED"
    assert created["error"] == "planner failed"
    assert status_response.json()["status"] == "FAILED"
    assert result_response.status_code == 409
    assert result_response.json()["detail"] == {
        "task_id": created["task_id"],
        "status": "FAILED",
        "error": "planner failed",
    }
    metadata = metadata_store.get(created["task_id"])
    assert metadata is not None
    assert metadata.status == "FAILED"
    assert metadata.error == "planner failed"


def test_job_status_falls_back_to_sqlite_metadata(monkeypatch, tmp_path: Path) -> None:
    client, store, _ = setup_client(monkeypatch, tmp_path, FakePlanner())
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        ).json()
        store.clear()
        response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}")
    finally:
        clear_overrides()

    assert response.status_code == 200
    payload = response.json()
    assert payload["task_id"] == created["task_id"]
    assert payload["status"] == "COMPLETED"
    assert payload["route"] == "DIRECT_LRC"
    assert payload["output_files"] == {
        "lrc": f"outputs/{created['task_id']}/result.lrc",
    }


def test_job_result_falls_back_to_sqlite_metadata_without_inline_outputs(
    monkeypatch,
    tmp_path: Path,
) -> None:
    client, store, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(outputs={"srt": "1\n00:00:01,000 --> 00:00:02,000\nHello\n"})),
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
        store.clear()
        response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result")
    finally:
        clear_overrides()

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "COMPLETED"
    assert payload["selected_route"] == "DIRECT_LRC"
    assert payload["outputs"] == {}
    assert payload["output_files"] == {
        "srt": f"outputs/{created['task_id']}/result.srt",
    }


def test_failed_job_result_falls_back_to_sqlite_metadata(monkeypatch, tmp_path: Path) -> None:
    client, store, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(error=RuntimeError("planner failed")),
    )
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song"},
        ).json()
        store.clear()
        response = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result")
    finally:
        clear_overrides()

    assert response.status_code == 409
    assert response.json()["detail"] == {
        "task_id": created["task_id"],
        "status": "FAILED",
        "error": "planner failed",
    }


def test_second_identical_job_hits_metadata_cache_without_planner(
    monkeypatch,
    tmp_path: Path,
) -> None:
    fake_planner = FakePlanner()
    client, _, _ = setup_client(monkeypatch, tmp_path, fake_planner)
    try:
        first = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "artist": "Artist", "requested_outputs": "lrc"},
        ).json()
        output_file = tmp_path / "outputs" / first["task_id"] / "result.lrc"
        original_mtime = output_file.stat().st_mtime_ns

        second = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"artist": "  artist ", "title": " song ", "requested_outputs": "lrc"},
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{second['task_id']}/result").json()
    finally:
        clear_overrides()

    assert len(fake_planner.requests) == 1
    assert second["status"] == "COMPLETED"
    assert second["route"] == "DIRECT_LRC"
    assert second["cache_hit"] is True
    assert second["source_task_id"] == first["task_id"]
    assert second["output_files"] == {"lrc": f"outputs/{first['task_id']}/result.lrc"}
    assert result["selected_route"] == "DIRECT_LRC"
    assert result["cache_hit"] is True
    assert result["source_task_id"] == first["task_id"]
    assert result["outputs"] == {}
    assert output_file.stat().st_mtime_ns == original_mtime
    assert not (tmp_path / "outputs" / second["task_id"]).exists()


def test_cache_miss_when_output_file_is_missing(monkeypatch, tmp_path: Path) -> None:
    fake_planner = FakePlanner()
    client, _, _ = setup_client(monkeypatch, tmp_path, fake_planner)
    try:
        first = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        ).json()
        (tmp_path / "outputs" / first["task_id"] / "result.lrc").unlink()

        second = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        ).json()
    finally:
        clear_overrides()

    assert len(fake_planner.requests) == 2
    assert second["cache_hit"] is False
    assert second["source_task_id"] is None
    assert second["output_files"] == {"lrc": f"outputs/{second['task_id']}/result.lrc"}


def test_cache_miss_when_requested_outputs_differ(monkeypatch, tmp_path: Path) -> None:
    fake_planner = FakePlanner()
    client, _, _ = setup_client(monkeypatch, tmp_path, fake_planner)
    try:
        client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        )
        second = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
    finally:
        clear_overrides()

    assert len(fake_planner.requests) == 2
    assert second["cache_hit"] is False


def test_cache_miss_when_profile_differs(monkeypatch, tmp_path: Path) -> None:
    fake_planner = FakePlanner()
    client, _, _ = setup_client(monkeypatch, tmp_path, fake_planner)
    try:
        client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc", "profile": "quality"},
        )
        second = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc", "profile": "fast"},
        ).json()
    finally:
        clear_overrides()

    assert len(fake_planner.requests) == 2
    assert second["cache_hit"] is False


def test_cache_ignores_unsafe_output_file_paths(monkeypatch, tmp_path: Path) -> None:
    fake_planner = FakePlanner()
    client, _, metadata_store = setup_client(monkeypatch, tmp_path, fake_planner)
    try:
        first = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        ).json()
        metadata = metadata_store.get(first["task_id"])
        assert metadata is not None
        metadata_store.save(
            LyricsJobMetadata(
                **{
                    **metadata.__dict__,
                    "output_files": {"lrc": "../outside/result.lrc"},
                }
            )
        )

        second = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        ).json()
    finally:
        clear_overrides()

    assert len(fake_planner.requests) == 2
    assert second["cache_hit"] is False


def test_transcribe_route_still_exists() -> None:
    paths = {route.path for route in app.routes if hasattr(route, "path")}

    assert "/api/transcribe" in paths
    assert "/api/ai-media/lyrics/jobs" in paths
    assert "/api/ai-media/lyrics/jobs/{task_id}" in paths
    assert "/api/ai-media/lyrics/jobs/{task_id}/result" in paths
