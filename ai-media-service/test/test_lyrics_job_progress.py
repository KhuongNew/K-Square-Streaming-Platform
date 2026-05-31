from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord  # noqa: E402
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402
from ai_lyric_system.api_server import main_api  # noqa: E402
from ai_lyric_system.api_server.lyrics_jobs import InMemoryLyricsJobStore  # noqa: E402
from ai_lyric_system.api_server.main_api import (  # noqa: E402
    app,
    get_job_metadata_store,
    get_lyrics_job_store,
    get_lyrics_planning_service,
    get_lyrics_progress_emitter,
    get_output_storage,
    get_whisper_timeline_candidates,
    get_whisper_timeline_provider,
)
from ai_lyric_system.database.job_metadata import LyricsJobMetadataStore  # noqa: E402
from ai_lyric_system.lyrics.route_decision import RouteType  # noqa: E402
from ai_lyric_system.orchestration.lyrics_planner import (  # noqa: E402
    LyricsCandidateReport,
    LyricsPlanResult,
)
from ai_lyric_system.orchestration.whisper_runtime_selection import WhisperTimelineCandidate  # noqa: E402
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402


class FakeEmitter:
    def __init__(self, *, fail: str | None = None) -> None:
        self.fail = fail
        self.events = []

    def emit(self, event):
        if self.fail == "raise":
            raise RuntimeError("emit failed")
        self.events.append(event.to_dict())
        if self.fail == "false":
            return False
        return True


class FakePlanner:
    def __init__(self, result: LyricsPlanResult) -> None:
        self.result = result
        self.requests = []

    def plan(self, request):
        self.requests.append(request)
        return self.result


class FakeTimelineProvider:
    def __init__(self, timeline: WhisperWordTimeline | None) -> None:
        self.timeline = timeline
        self.calls = []

    def get_timeline(self, audio_path: Path, *, task_id: str, context):
        self.calls.append({"audio_path": audio_path, "task_id": task_id, "context": context})
        return self.timeline


def timeline(words: list[tuple[str, float, float]], *, has_word_timestamps: bool = True):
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


def make_result(route: RouteType, *, outputs: dict[str, str] | None = None) -> LyricsPlanResult:
    candidate = LyricsCandidateReport(
        provider_name="lrclib",
        source_id="1",
        title="Song",
        artist="Artist",
        duration_seconds=4.0,
        has_synced_lyrics=route == RouteType.DIRECT_LRC,
        has_plain_lyrics=route == RouteType.ALIGN_EXTERNAL_LYRICS,
        confidence_score=0.95,
    )
    return LyricsPlanResult(
        audio_sha256="sha",
        duration_seconds=4.0,
        candidates=[candidate] if route != RouteType.AI_ONLY else [],
        confidence_report=[],
        selected_route=route,
        selected_candidate=candidate if route != RouteType.AI_ONLY else None,
        outputs=outputs or ({"lrc": "[00:01.00]Hello\n"} if route == RouteType.DIRECT_LRC else {}),
        warnings=[],
        selected_lyrics_text="hello world" if route == RouteType.ALIGN_EXTERNAL_LYRICS else None,
    )


def setup_client(
    monkeypatch,
    tmp_path: Path,
    planner: FakePlanner,
    *,
    emitter: FakeEmitter | None = None,
    provider: FakeTimelineProvider | None = None,
    timeline_candidates: list[WhisperTimelineCandidate] | None = None,
) -> tuple[TestClient, LyricsJobMetadataStore]:
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(exist_ok=True)
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    metadata_store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    app.dependency_overrides[get_lyrics_planning_service] = lambda: planner
    app.dependency_overrides[get_lyrics_job_store] = lambda: InMemoryLyricsJobStore()
    app.dependency_overrides[get_output_storage] = lambda: OutputStorage(
        base_output_dir=tmp_path / "outputs"
    )
    app.dependency_overrides[get_job_metadata_store] = lambda: metadata_store
    if emitter is not None:
        app.dependency_overrides[get_lyrics_progress_emitter] = lambda: emitter
    if provider is not None:
        app.dependency_overrides[get_whisper_timeline_provider] = lambda: provider
    if timeline_candidates is not None:
        app.dependency_overrides[get_whisper_timeline_candidates] = lambda: timeline_candidates
    return TestClient(app), metadata_store


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def stages(emitter: FakeEmitter) -> list[str]:
    return [event["stage"] for event in emitter.events]


def create_job(
    client: TestClient,
    *,
    content: bytes = b"fake audio",
    requested_outputs: str = "srt,vtt,lrc,json",
) -> dict:
    return client.post(
        "/api/ai-media/lyrics/jobs",
        files={"file": ("song.mp3", content, "audio/mpeg")},
        data={"title": "Song", "artist": "Artist", "requested_outputs": requested_outputs},
    ).json()


def test_direct_lrc_emits_core_progress_events(monkeypatch, tmp_path: Path) -> None:
    emitter = FakeEmitter()
    planner = FakePlanner(make_result(RouteType.DIRECT_LRC, outputs={"lrc": "[00:01.00]Hello\n"}))
    client, _ = setup_client(monkeypatch, tmp_path, planner, emitter=emitter)
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["route"] == "DIRECT_LRC"
    assert stages(emitter) == [
        "task_created",
        "cache_check_started",
        "cache_miss",
        "lyrics_search_started",
        "route_decided",
        "direct_lrc_used",
        "formatting_started",
        "formatting_done",
        "subtitle_done",
    ]
    assert all(event["task_id"] == created["task_id"] for event in emitter.events)
    route_event = emitter.events[4]
    assert route_event["data"]["route"] == "DIRECT_LRC"
    assert "lrc" in route_event["data"]["output_keys"]


def test_cache_hit_emits_cache_hit_and_skips_planner(monkeypatch, tmp_path: Path) -> None:
    first_emitter = FakeEmitter()
    planner = FakePlanner(make_result(RouteType.DIRECT_LRC, outputs={"lrc": "[00:01.00]Hello\n"}))
    client, _ = setup_client(monkeypatch, tmp_path, planner, emitter=first_emitter)
    try:
        first = create_job(client, content=b"same audio", requested_outputs="lrc")
    finally:
        clear_overrides()

    second_emitter = FakeEmitter()
    client, _ = setup_client(monkeypatch, tmp_path, planner, emitter=second_emitter)
    try:
        second = create_job(client, content=b"same audio", requested_outputs="lrc")
    finally:
        clear_overrides()

    assert len(planner.requests) == 1
    assert second["cache_hit"] is True
    assert second["source_task_id"] == first["task_id"]
    assert stages(second_emitter) == [
        "task_created",
        "cache_check_started",
        "cache_hit",
        "subtitle_done",
    ]


def test_align_external_emits_alignment_events(monkeypatch, tmp_path: Path) -> None:
    emitter = FakeEmitter()
    provider = FakeTimelineProvider(timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]))
    client, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(RouteType.ALIGN_EXTERNAL_LYRICS)),
        emitter=emitter,
        provider=provider,
    )
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["route"] == "ALIGN_EXTERNAL_LYRICS"
    assert "alignment_started" in stages(emitter)
    assert "alignment_done" in stages(emitter)
    assert stages(emitter).index("alignment_started") < stages(emitter).index("alignment_done")


def test_runtime_selection_emits_source_selection_events(monkeypatch, tmp_path: Path) -> None:
    emitter = FakeEmitter()
    client, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(RouteType.ALIGN_EXTERNAL_LYRICS)),
        emitter=emitter,
        provider=FakeTimelineProvider(None),
        timeline_candidates=[
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            )
        ],
    )
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["selected_input_source"] == "raw"
    assert "source_selection_started" in stages(emitter)
    assert "source_selection_done" in stages(emitter)
    done_event = next(event for event in emitter.events if event["stage"] == "source_selection_done")
    assert done_event["data"]["selected_input_source"] == "raw"
    assert done_event["data"]["selected_profile"] == "lyrics_vad_off"


def test_ai_only_emits_formatting_and_subtitle_events(monkeypatch, tmp_path: Path) -> None:
    emitter = FakeEmitter()
    provider = FakeTimelineProvider(timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]))
    client, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(RouteType.AI_ONLY)),
        emitter=emitter,
        provider=provider,
    )
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["route"] == "AI_ONLY"
    assert "formatting_started" in stages(emitter)
    assert "formatting_done" in stages(emitter)
    assert stages(emitter)[-1] == "subtitle_done"


def test_low_confidence_event_is_emitted(monkeypatch, tmp_path: Path) -> None:
    emitter = FakeEmitter()
    provider = FakeTimelineProvider(
        timeline([("coarse", 0.0, 0.4), ("timing", 0.4, 0.8)], has_word_timestamps=False)
    )
    client, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(RouteType.AI_ONLY)),
        emitter=emitter,
        provider=provider,
    )
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["low_confidence"] is True
    low_event = next(event for event in emitter.events if event["stage"] == "low_confidence")
    assert low_event["data"]["low_confidence"] is True
    assert isinstance(low_event["data"]["warning_count"], int)


def test_emitter_failure_does_not_crash_job(monkeypatch, tmp_path: Path) -> None:
    emitter = FakeEmitter(fail="raise")
    client, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(RouteType.DIRECT_LRC, outputs={"lrc": "[00:01.00]Hello\n"})),
        emitter=emitter,
    )
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["status"] == "COMPLETED"
    assert created["route"] == "DIRECT_LRC"


def test_emitter_false_return_does_not_crash_job(monkeypatch, tmp_path: Path) -> None:
    emitter = FakeEmitter(fail="false")
    client, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(RouteType.DIRECT_LRC, outputs={"lrc": "[00:01.00]Hello\n"})),
        emitter=emitter,
    )
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["status"] == "COMPLETED"
    assert stages(emitter)


def test_no_emitter_keeps_job_behavior(monkeypatch, tmp_path: Path) -> None:
    client, _ = setup_client(
        monkeypatch,
        tmp_path,
        FakePlanner(make_result(RouteType.DIRECT_LRC, outputs={"lrc": "[00:01.00]Hello\n"})),
    )
    try:
        created = create_job(client)
    finally:
        clear_overrides()

    assert created["status"] == "COMPLETED"
    assert created["route"] == "DIRECT_LRC"
    assert created["output_files"] == {"lrc": f"outputs/{created['task_id']}/result.lrc"}


def test_transcribe_route_still_exists() -> None:
    paths = {route.path for route in app.routes if hasattr(route, "path")}

    assert "/api/transcribe" in paths
