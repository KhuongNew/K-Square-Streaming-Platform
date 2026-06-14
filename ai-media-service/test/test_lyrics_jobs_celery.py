from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

from fastapi.testclient import TestClient


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord  # noqa: E402
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402
from ai_lyric_system.api_server import main_api  # noqa: E402
from ai_lyric_system.api_server.lyrics_jobs import (  # noqa: E402
    InMemoryLyricsJobStore,
    LyricsJobRecord,
)
from ai_lyric_system.ai_worker.input_acquisition import AcquiredInput  # noqa: E402
from ai_lyric_system.ai_worker.job_runner import run_lyrics_job  # noqa: E402
from ai_lyric_system.api_server.main_api import (  # noqa: E402
    app,
    execute_lyrics_job_payload,
    get_job_metadata_store,
    get_redis_job_state_store,
    get_lyrics_async_enabled,
    get_lyrics_celery_task,
    get_lyrics_job_store,
    get_lyrics_planning_service,
    get_output_storage,
)
from ai_lyric_system.config.settings import load_settings  # noqa: E402
from ai_lyric_system.database.job_metadata import LyricsJobMetadataStore  # noqa: E402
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


class FakeCeleryTask:
    def __init__(self, *, error: Exception | None = None) -> None:
        self.error = error
        self.calls = []

    def apply_async(self, *, args, task_id: str):
        self.calls.append({"args": args, "task_id": task_id})
        if self.error is not None:
            raise self.error
        return type("AsyncResult", (), {"id": task_id})()


class FakeTimelineProvider:
    def __init__(self, timeline: WhisperWordTimeline | None) -> None:
        self.timeline = timeline

    def get_timeline(self, audio_path: Path, *, task_id: str, context):
        return self.timeline


class FakeRedisStateStore:
    def __init__(self) -> None:
        self.saved = []
        self.values = {}
        self.claimed = set()

    def save(self, metadata):
        self.saved.append(metadata)
        self.values[metadata.task_id] = vars(metadata).copy()
        return True

    def get(self, task_id):
        return self.values.get(task_id)

    def claim_execution(self, task_id):
        state = self.get(task_id)
        if state and state.get("status") == "COMPLETED":
            return "completed"
        if task_id in self.claimed:
            return "running"
        self.claimed.add(task_id)
        return "claimed"

    def release_execution(self, task_id):
        self.claimed.discard(task_id)


def timeline(words: list[tuple[str, float, float]]) -> WhisperWordTimeline:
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
        has_word_timestamps=True,
    )


def make_result(
    *,
    route: RouteType = RouteType.DIRECT_LRC,
    outputs: dict[str, str] | None = None,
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
    )
    return LyricsPlanResult(
        audio_sha256="abc123",
        duration_seconds=120.0,
        candidates=[candidate] if route != RouteType.AI_ONLY else [],
        confidence_report=[],
        selected_route=route,
        selected_candidate=candidate if route != RouteType.AI_ONLY else None,
        outputs=outputs or ({"lrc": "[00:01.00]Hello\n"} if route == RouteType.DIRECT_LRC else {}),
        warnings=[],
    )


def make_audio(tmp_path: Path, content: bytes = b"fake audio") -> Path:
    audio_path = tmp_path / "song.mp3"
    audio_path.write_bytes(content)
    return audio_path


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def test_lyrics_async_config_defaults_disabled(monkeypatch) -> None:
    monkeypatch.delenv("ENABLE_LYRICS_ASYNC", raising=False)

    assert load_settings().enable_lyrics_async is False
    assert get_lyrics_async_enabled() is False


def test_lyrics_async_config_enabled_from_env(monkeypatch) -> None:
    monkeypatch.setenv("ENABLE_LYRICS_ASYNC", "true")

    assert load_settings().enable_lyrics_async is True
    assert get_lyrics_async_enabled() is True


def test_async_enqueue_path_returns_task_id_without_running_planner(monkeypatch, tmp_path: Path) -> None:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    fake_planner = FakePlanner()
    fake_task = FakeCeleryTask()
    metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    app.dependency_overrides[get_lyrics_planning_service] = lambda: fake_planner
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(tmp_path / "outputs")
    app.dependency_overrides[get_job_metadata_store] = lambda: metadata_store
    app.dependency_overrides[get_lyrics_celery_task] = lambda: fake_task

    try:
        client = TestClient(app)
        response = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc", "async_mode": "true"},
        )
    finally:
        clear_overrides()

    payload = response.json()
    assert response.status_code == 202
    assert payload["task_id"]
    assert payload["status"] == "QUEUED"
    assert fake_planner.requests == []
    assert len(fake_task.calls) == 1
    assert fake_task.calls[0]["task_id"] == payload["task_id"]
    task_payload = fake_task.calls[0]["args"][0]
    assert task_payload["execution_spec_version"] == 1
    assert task_payload["task_id"] == payload["task_id"]
    assert task_payload["cleanup_audio"] is True
    assert metadata_store.get(payload["task_id"]) is not None


def test_enabled_config_makes_endpoint_enqueue_with_fake_task(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ENABLE_LYRICS_ASYNC", "true")
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    fake_planner = FakePlanner()
    fake_task = FakeCeleryTask()
    app.dependency_overrides[get_lyrics_planning_service] = lambda: fake_planner
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(tmp_path / "outputs")
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(tmp_path / "jobs.db")
    app.dependency_overrides[get_lyrics_celery_task] = lambda: fake_task

    try:
        client = TestClient(app)
        response = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 202
    assert response.json()["status"] == "QUEUED"
    assert fake_planner.requests == []
    assert len(fake_task.calls) == 1


def test_async_dependency_can_enable_enqueue_without_form_flag(monkeypatch, tmp_path: Path) -> None:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    fake_task = FakeCeleryTask()
    app.dependency_overrides[get_lyrics_planning_service] = lambda: FakePlanner()
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(tmp_path / "outputs")
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(tmp_path / "jobs.db")
    app.dependency_overrides[get_lyrics_celery_task] = lambda: fake_task
    app.dependency_overrides[get_lyrics_async_enabled] = lambda: True

    try:
        client = TestClient(app)
        response = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 202
    assert response.json()["status"] == "QUEUED"
    assert len(fake_task.calls) == 1


def test_media_file_id_enqueues_storage_agnostic_source_without_audio_path(
    tmp_path: Path,
) -> None:
    fake_task = FakeCeleryTask()
    redis_state = FakeRedisStateStore()
    app.dependency_overrides[get_lyrics_planning_service] = lambda: FakePlanner()
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(tmp_path / "outputs")
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(
        tmp_path / "jobs.db"
    )
    app.dependency_overrides[get_redis_job_state_store] = lambda: redis_state
    app.dependency_overrides[get_lyrics_celery_task] = lambda: fake_task

    try:
        response = TestClient(app).post(
            "/api/ai-media/lyrics/jobs",
            data={
                "media_file_id": "42",
                "title": "Stored song",
                "requested_outputs": "lrc,srt",
            },
        )
    finally:
        clear_overrides()

    assert response.status_code == 202
    assert response.json()["status"] == "QUEUED"
    task_payload = fake_task.calls[0]["args"][0]
    assert task_payload["execution_spec_version"] == 1
    assert "audio_path" not in task_payload
    assert task_payload["input_source"] == {"type": "media_core", "file_id": 42}
    assert redis_state.saved[0].status == "QUEUED"


def test_api_dispatch_executes_with_separate_worker_sqlite(
    monkeypatch,
    tmp_path: Path,
) -> None:
    fake_task = FakeCeleryTask()
    shared_state = FakeRedisStateStore()
    api_store = LyricsJobMetadataStore(tmp_path / "api.db")
    worker_store = LyricsJobMetadataStore(tmp_path / "worker.db")
    app.dependency_overrides[get_lyrics_planning_service] = lambda: FakePlanner()
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(tmp_path / "outputs")
    app.dependency_overrides[get_job_metadata_store] = lambda: api_store
    app.dependency_overrides[get_redis_job_state_store] = lambda: shared_state
    app.dependency_overrides[get_lyrics_celery_task] = lambda: fake_task

    try:
        response = TestClient(app).post(
            "/api/ai-media/lyrics/jobs",
            data={
                "media_file_id": "42",
                "title": "Cross runtime",
                "requested_outputs": "lrc,json",
            },
        )
    finally:
        clear_overrides()

    task_id = response.json()["task_id"]
    dispatched = fake_task.calls[0]["args"][0]
    audio = tmp_path / "input.wav"
    audio.write_bytes(b"audio")

    class Acquirer:
        def acquire(self, payload):
            assert payload["input_source"] == {"type": "media_core", "file_id": 42}
            return AcquiredInput(audio, True, "media_core")

    monkeypatch.setattr(
        "ai_lyric_system.ai_worker.job_runner.validate_audio_input",
        lambda path, settings: type(
            "Probe",
            (),
            {"duration_seconds": 1.0, "codec": "pcm_s16le"},
        )(),
    )
    settings = replace(
        load_settings(),
        output_dir=tmp_path / "outputs",
        temp_root=tmp_path / "temp",
        mock_processing_enabled=True,
    )

    assert response.status_code == 202
    assert api_store.get(task_id) is not None
    assert worker_store.get(task_id) is None
    result = run_lyrics_job(
        dispatched,
        settings=settings,
        metadata_store=worker_store,
        state_store=shared_state,
        acquirer=Acquirer(),
    )

    assert result["status"] == "COMPLETED"
    assert worker_store.get(task_id).status == "COMPLETED"
    assert shared_state.get(task_id)["status"] == "COMPLETED"

    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_job_metadata_store] = lambda: api_store
    app.dependency_overrides[get_redis_job_state_store] = lambda: shared_state
    try:
        status_response = TestClient(app).get(
            f"/api/ai-media/lyrics/jobs/{task_id}"
        )
    finally:
        clear_overrides()

    assert status_response.status_code == 200
    assert status_response.json()["status"] == "COMPLETED"
    assert api_store.get(task_id).status == "COMPLETED"


def test_async_enqueue_failure_returns_controlled_error(monkeypatch, tmp_path: Path) -> None:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    app.dependency_overrides[get_lyrics_planning_service] = lambda: FakePlanner()
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(tmp_path / "outputs")
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(tmp_path / "jobs.db")
    app.dependency_overrides[get_lyrics_celery_task] = lambda: FakeCeleryTask(error=RuntimeError("broker down"))

    try:
        client = TestClient(app)
        response = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc", "async_mode": "true"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 503
    assert "Could not enqueue lyrics job task" in response.json()["detail"]


def test_worker_execution_with_fake_planner_produces_direct_lrc_outputs(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    storage = OutputStorage(tmp_path / "outputs")

    payload = execute_lyrics_job_payload(
        {
            "task_id": "worker-direct",
            "audio_path": str(audio_path),
            "title": "Song",
            "requested_outputs": "lrc",
        },
        planner=FakePlanner(make_result(outputs={"lrc": "[00:01.00]Hello\n"})),
        storage=storage,
        metadata_store=metadata_store,
    )

    assert payload["status"] == "COMPLETED"
    assert payload["route"] == "DIRECT_LRC"
    assert payload["output_files"] == {"lrc": "outputs/worker-direct/result.lrc"}
    assert (tmp_path / "outputs" / "worker-direct" / "result.lrc").is_file()
    assert metadata_store.get("worker-direct") is not None


def test_worker_execution_with_fake_ai_only_timeline_produces_outputs(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    storage = OutputStorage(tmp_path / "outputs")

    payload = execute_lyrics_job_payload(
        {
            "task_id": "worker-ai",
            "audio_path": str(audio_path),
            "title": "Song",
            "requested_outputs": "srt",
        },
        planner=FakePlanner(make_result(route=RouteType.AI_ONLY, outputs={})),
        storage=storage,
        metadata_store=metadata_store,
        timeline_provider=FakeTimelineProvider(timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)])),
    )

    assert payload["status"] == "COMPLETED"
    assert payload["route"] == "AI_ONLY"
    assert payload["output_files"] == {"srt": "outputs/worker-ai/result.srt"}


def test_failed_worker_job_persists_failed_metadata(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")

    payload = execute_lyrics_job_payload(
        {
            "task_id": "worker-failed",
            "audio_path": str(audio_path),
            "title": "Song",
        },
        planner=FakePlanner(error=RuntimeError("planner failed")),
        metadata_store=metadata_store,
        storage=OutputStorage(tmp_path / "outputs"),
    )

    metadata = metadata_store.get("worker-failed")
    assert payload["status"] == "FAILED"
    assert payload["error"] == "AI lyrics processing failed"
    assert metadata is not None
    assert metadata.status == "FAILED"
    assert metadata.error == "AI lyrics processing failed"
    assert metadata.failure_code == "AI_PROCESSING_FAILED"


def test_status_result_and_download_work_from_sqlite_after_worker_completion(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    storage = OutputStorage(tmp_path / "outputs")
    execute_lyrics_job_payload(
        {
            "task_id": "worker-download",
            "audio_path": str(audio_path),
            "title": "Song",
            "requested_outputs": "lrc",
        },
        planner=FakePlanner(make_result(outputs={"lrc": "[00:01.00]Hello\n"})),
        storage=storage,
        metadata_store=metadata_store,
    )
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_job_metadata_store] = lambda: metadata_store
    app.dependency_overrides[get_output_storage] = lambda: storage
    try:
        client = TestClient(app)
        status_response = client.get("/api/ai-media/lyrics/jobs/worker-download")
        result_response = client.get("/api/ai-media/lyrics/jobs/worker-download/result")
        download_response = client.get("/api/ai-media/lyrics/jobs/worker-download/outputs/lrc")
    finally:
        clear_overrides()

    assert status_response.status_code == 200
    assert status_response.json()["status"] == "COMPLETED"
    assert result_response.status_code == 200
    assert result_response.json()["output_files"] == {"lrc": "outputs/worker-download/result.lrc"}
    assert download_response.status_code == 200
    assert "Hello" in download_response.text


def test_download_prefers_redis_artifacts_over_stale_api_memory(tmp_path: Path) -> None:
    task_id = "fa1e1fb865724800802a40dce652ce3e"
    output_dir = tmp_path / "outputs"
    artifact_dir = output_dir / task_id
    artifact_dir.mkdir(parents=True)
    (artifact_dir / "result.json").write_text('{"ok": true}', encoding="utf-8")

    job_store = InMemoryLyricsJobStore()
    job_store._jobs[task_id] = LyricsJobRecord(
        task_id=task_id,
        status="QUEUED",
        progress=0,
        current_stage="queued",
        output_files={},
    )
    redis_state = FakeRedisStateStore()
    redis_state.values[task_id] = {
        "task_id": task_id,
        "status": "COMPLETED",
        "progress": 100,
        "current_stage": "subtitle_done",
        "output_files": {
            "json": f"outputs/{task_id}/result.json",
        },
    }
    app.dependency_overrides[get_lyrics_job_store] = lambda: job_store
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(
        tmp_path / "api.db"
    )
    app.dependency_overrides[get_redis_job_state_store] = lambda: redis_state
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(output_dir)
    try:
        response = TestClient(app).get(
            f"/api/ai-media/lyrics/jobs/{task_id}/outputs/json"
        )
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert response.json() == {"ok": True}
    assert "result.json" in response.headers["content-disposition"]


def test_sync_fallback_still_works(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ENABLE_LYRICS_ASYNC", "false")
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir()
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    fake_planner = FakePlanner()
    fake_task = FakeCeleryTask()
    app.dependency_overrides[get_lyrics_planning_service] = lambda: fake_planner
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(tmp_path / "outputs")
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(tmp_path / "jobs.db")
    app.dependency_overrides[get_lyrics_celery_task] = lambda: fake_task

    try:
        client = TestClient(app)
        response = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"same audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        )
    finally:
        clear_overrides()

    assert response.status_code == 202
    assert response.json()["status"] == "COMPLETED"
    assert len(fake_planner.requests) == 1
    assert fake_task.calls == []


def test_transcribe_route_still_exists() -> None:
    paths = {route.path for route in app.routes if hasattr(route, "path")}

    assert "/api/transcribe" in paths
