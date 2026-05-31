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
    get_external_lyrics_alignment_service,
    get_job_metadata_store,
    get_lyrics_job_store,
    get_lyrics_planning_service,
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
from ai_lyric_system.orchestration.whisper_runtime_factory import (  # noqa: E402
    build_whisper_timeline_provider,
)
from ai_lyric_system.orchestration.whisper_runtime_selection import WhisperTimelineCandidate  # noqa: E402
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402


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
        self.calls.append(
            {
                "audio_path": audio_path,
                "task_id": task_id,
                "context": context,
            }
        )
        return self.timeline


def make_align_result(*, selected_lyrics_text: str | None) -> LyricsPlanResult:
    candidate = LyricsCandidateReport(
        provider_name="lrclib",
        source_id="plain-1",
        title="Song",
        artist="Artist",
        duration_seconds=4.0,
        has_synced_lyrics=False,
        has_plain_lyrics=selected_lyrics_text is not None,
        confidence_score=0.8,
        duration_delta=0.0,
    )
    return LyricsPlanResult(
        audio_sha256="planner-sha",
        duration_seconds=4.0,
        candidates=[candidate],
        confidence_report=[],
        selected_route=RouteType.ALIGN_EXTERNAL_LYRICS,
        selected_candidate=candidate,
        outputs={},
        warnings=[],
        selected_lyrics_text=selected_lyrics_text,
    )


def make_direct_result() -> LyricsPlanResult:
    candidate = LyricsCandidateReport(
        provider_name="lrclib",
        source_id="direct-1",
        title="Song",
        artist="Artist",
        duration_seconds=4.0,
        has_synced_lyrics=True,
        has_plain_lyrics=True,
        confidence_score=0.95,
    )
    return LyricsPlanResult(
        audio_sha256="planner-sha",
        duration_seconds=4.0,
        candidates=[candidate],
        confidence_report=[],
        selected_route=RouteType.DIRECT_LRC,
        selected_candidate=candidate,
        outputs={"lrc": "[00:01.00]Hello world\n"},
        warnings=[],
    )


def make_ai_only_result() -> LyricsPlanResult:
    return LyricsPlanResult(
        audio_sha256="planner-sha",
        duration_seconds=4.0,
        candidates=[],
        confidence_report=[],
        selected_route=RouteType.AI_ONLY,
        selected_candidate=None,
        outputs={},
        warnings=[],
    )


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


def setup_client(
    monkeypatch,
    tmp_path: Path,
    planner: FakePlanner,
    provider: FakeTimelineProvider,
    timeline_candidates: list[WhisperTimelineCandidate] | None = None,
):
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True)
    monkeypatch.setattr(main_api, "INPUT_DIR", upload_dir)
    output_storage = OutputStorage(base_output_dir=tmp_path / "outputs")
    job_store = InMemoryLyricsJobStore()
    app.dependency_overrides[get_lyrics_planning_service] = lambda: planner
    app.dependency_overrides[get_lyrics_job_store] = lambda: job_store
    app.dependency_overrides[get_output_storage] = lambda: output_storage
    app.dependency_overrides[get_job_metadata_store] = lambda: LyricsJobMetadataStore(
        tmp_path / "jobs.db"
    )
    app.dependency_overrides[get_whisper_timeline_provider] = lambda: provider
    app.dependency_overrides[get_whisper_timeline_candidates] = lambda: timeline_candidates or []
    app.dependency_overrides[get_external_lyrics_alignment_service] = (
        lambda: main_api.external_alignment_service
    )
    return TestClient(app)


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def test_align_external_job_creates_outputs_and_persists_files(monkeypatch, tmp_path: Path) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world\nsing again"))
    provider = FakeTimelineProvider(
        timeline(
            [
                ("hello", 0.0, 0.3),
                ("world", 0.3, 0.8),
                ("sing", 1.5, 1.8),
                ("again", 1.8, 2.2),
            ]
        )
    )
    client = setup_client(monkeypatch, tmp_path, planner, provider)
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={
                "title": "Song",
                "artist": "Artist",
                "requested_outputs": "srt,vtt,lrc,json",
            },
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result").json()
    finally:
        clear_overrides()

    assert len(planner.requests) == 1
    assert len(provider.calls) == 1
    assert created["status"] == "COMPLETED"
    assert created["route"] == "ALIGN_EXTERNAL_LYRICS"
    assert created["low_confidence"] is False
    assert set(result["outputs"]) == {"srt", "vtt", "lrc", "json"}
    assert set(result["output_files"]) == {"srt", "vtt", "lrc", "json"}
    assert (tmp_path / "outputs" / created["task_id"] / "result.srt").is_file()
    assert result["low_confidence"] is False


def test_align_external_opt_in_engine_provider_creates_outputs_and_downloads(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world\nsing again"))
    engine_calls = []

    def fake_engine(path: Path, context):
        engine_calls.append((path, context))
        return [
            {
                "words": [
                    {"word": "hello", "start": 0.0, "end": 0.3},
                    {"word": "world", "start": 0.3, "end": 0.8},
                    {"word": "sing", "start": 1.5, "end": 1.8},
                    {"word": "again", "start": 1.8, "end": 2.2},
                ]
            }
        ]

    provider = build_whisper_timeline_provider(fake_engine)
    client = setup_client(monkeypatch, tmp_path, planner, provider)
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={
                "title": "Song",
                "artist": "Artist",
                "requested_outputs": "srt,vtt,lrc,json",
            },
        ).json()
        result = client.get(f"/api/ai-media/lyrics/jobs/{created['task_id']}/result").json()
        download = client.get(
            f"/api/ai-media/lyrics/jobs/{created['task_id']}/outputs/srt"
        )
    finally:
        clear_overrides()

    assert len(engine_calls) == 1
    assert created["status"] == "COMPLETED"
    assert created["route"] == "ALIGN_EXTERNAL_LYRICS"
    assert created["low_confidence"] is False
    assert set(result["output_files"]) == {"srt", "vtt", "lrc", "json"}
    assert download.status_code == 200
    assert "hello world" in download.text.lower()


def test_align_external_opt_in_engine_exception_returns_warning(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world"))

    def fake_engine(path: Path, context):
        raise RuntimeError("engine unavailable")

    provider = build_whisper_timeline_provider(fake_engine)
    client = setup_client(monkeypatch, tmp_path, planner, provider)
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
    assert created["low_confidence"] is True
    assert created["output_files"] == {}
    assert result["outputs"] == {}
    assert "Whisper timeline engine failed: engine unavailable" in result["alignment_warnings"]


def test_align_external_segment_only_provider_marks_low_confidence(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world"))

    def fake_engine(path: Path, context):
        return [{"text": "hello world", "start": 0.0, "end": 1.0}]

    provider = build_whisper_timeline_provider(fake_engine)
    client = setup_client(monkeypatch, tmp_path, planner, provider)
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
    assert created["low_confidence"] is True
    assert result["output_files"] == {"srt": f"outputs/{created['task_id']}/result.srt"}
    assert "real word timestamps are required" in " ".join(result["alignment_warnings"])


def test_align_external_low_confidence_outputs_are_marked(monkeypatch, tmp_path: Path) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="alpha beta\ngamma delta"))
    provider = FakeTimelineProvider(timeline([("unrelated", 0.0, 0.5), ("words", 0.5, 1.0)]))
    client = setup_client(monkeypatch, tmp_path, planner, provider)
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
    assert result["low_confidence"] is True
    assert "external lyrics alignment confidence is low" in result["alignment_warnings"]
    assert result["output_files"] == {"srt": f"outputs/{created['task_id']}/result.srt"}


def test_align_external_missing_timeline_returns_controlled_warning(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world"))
    provider = FakeTimelineProvider(None)
    client = setup_client(monkeypatch, tmp_path, planner, provider)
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
    assert created["route"] == "ALIGN_EXTERNAL_LYRICS"
    assert created["low_confidence"] is True
    assert result["outputs"] == {}
    assert result["output_files"] == {}
    assert result["low_confidence"] is True


def test_align_external_missing_lyrics_does_not_call_timeline_provider(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text=None))
    provider = FakeTimelineProvider(timeline([("hello", 0.0, 0.5)]))
    client = setup_client(monkeypatch, tmp_path, planner, provider)
    try:
        created = client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "srt"},
        ).json()
    finally:
        clear_overrides()

    assert created["status"] == "COMPLETED"
    assert created["output_files"] == {}
    assert created["low_confidence"] is True
    assert provider.calls == []
    assert "no external lyrics text is available" in " ".join(created["alignment_warnings"])


def test_direct_lrc_does_not_call_timeline_provider_and_ai_only_can_use_it(
    monkeypatch,
    tmp_path: Path,
) -> None:
    provider = FakeTimelineProvider(timeline([("hello", 0.0, 0.5)]))
    direct_client = setup_client(monkeypatch, tmp_path / "direct", FakePlanner(make_direct_result()), provider)
    try:
        direct = direct_client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        ).json()
    finally:
        clear_overrides()

    ai_provider = FakeTimelineProvider(timeline([("hello", 0.0, 0.5)]))
    ai_client = setup_client(monkeypatch, tmp_path / "ai", FakePlanner(make_ai_only_result()), ai_provider)
    try:
        ai_only = ai_client.post(
            "/api/ai-media/lyrics/jobs",
            files={"file": ("song.mp3", b"fake audio", "audio/mpeg")},
            data={"title": "Song", "requested_outputs": "lrc"},
        ).json()
    finally:
        clear_overrides()

    assert direct["route"] == "DIRECT_LRC"
    assert provider.calls == []
    assert ai_only["route"] == "AI_ONLY"
    assert len(ai_provider.calls) == 1
    assert ai_only["output_files"] == {"lrc": f"outputs/{ai_only['task_id']}/result.lrc"}


def test_align_external_uses_injected_runtime_selection_candidate(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world"))
    provider = FakeTimelineProvider(None)
    client = setup_client(
        monkeypatch,
        tmp_path,
        planner,
        provider,
        timeline_candidates=[
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            )
        ],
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

    assert provider.calls == []
    assert created["status"] == "COMPLETED"
    assert created["route"] == "ALIGN_EXTERNAL_LYRICS"
    assert created["low_confidence"] is False
    assert "Whisper runtime selection use_raw: no comparison candidate" in created["alignment_warnings"]
    assert created["selected_input_source"] == "raw"
    assert created["selected_profile"] == "lyrics_vad_off"
    assert created["selection_confidence"] == "medium"
    assert created["selection_reason"] == "no comparison candidate"
    assert result["selected_input_source"] == "raw"
    assert result["selected_profile"] == "lyrics_vad_off"
    assert result["output_files"] == {"srt": f"outputs/{created['task_id']}/result.srt"}


def test_align_external_runtime_selection_chooses_better_demucs_alignment(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world"))
    provider = FakeTimelineProvider(None)
    client = setup_client(
        monkeypatch,
        tmp_path,
        planner,
        provider,
        timeline_candidates=[
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("noise", 0.0, 0.4), ("words", 0.4, 0.8)]),
            ),
            WhisperTimelineCandidate(
                input_source="demucs_vocals",
                profile_name="lyrics_vad_soft",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
        ],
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

    assert provider.calls == []
    assert created["low_confidence"] is False
    assert created["selected_input_source"] == "demucs_vocals"
    assert created["selected_profile"] == "lyrics_vad_soft"
    assert created["selection_reason"] == "better alignment score"
    assert result["selected_input_source"] == "demucs_vocals"
    assert result["output_files"] == {"srt": f"outputs/{created['task_id']}/result.srt"}


def test_align_external_inconclusive_runtime_selection_does_not_persist_outputs(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_align_result(selected_lyrics_text="hello world"))
    provider = FakeTimelineProvider(None)
    client = setup_client(
        monkeypatch,
        tmp_path,
        planner,
        provider,
        timeline_candidates=[
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
            WhisperTimelineCandidate(
                input_source="demucs_vocals",
                profile_name="lyrics_vad_soft",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
        ],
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

    assert provider.calls == []
    assert created["low_confidence"] is True
    assert created["output_files"] == {}
    assert result["outputs"] == {}
    assert result["output_files"] == {}
    assert result["selected_input_source"] == "none"
    assert result["selected_profile"] is None
    assert result["selection_reason"] == "close scores"
    assert "inconclusive_manual_review: close scores" in " ".join(result["alignment_warnings"])


def test_ai_only_uses_runtime_selection_candidate_when_available(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_ai_only_result())
    provider = FakeTimelineProvider(None)
    client = setup_client(
        monkeypatch,
        tmp_path,
        planner,
        provider,
        timeline_candidates=[
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            )
        ],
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

    assert provider.calls == []
    assert created["route"] == "AI_ONLY"
    assert created["selected_input_source"] == "raw"
    assert created["selected_profile"] == "lyrics_vad_off"
    assert result["output_files"] == {"srt": f"outputs/{created['task_id']}/result.srt"}


def test_ai_only_inconclusive_runtime_selection_does_not_persist_outputs(
    monkeypatch,
    tmp_path: Path,
) -> None:
    planner = FakePlanner(make_ai_only_result())
    provider = FakeTimelineProvider(None)
    client = setup_client(
        monkeypatch,
        tmp_path,
        planner,
        provider,
        timeline_candidates=[
            WhisperTimelineCandidate(
                input_source="raw",
                profile_name="lyrics_vad_off",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
            WhisperTimelineCandidate(
                input_source="demucs_vocals",
                profile_name="lyrics_vad_soft",
                timeline=timeline([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            ),
        ],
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

    assert provider.calls == []
    assert created["low_confidence"] is True
    assert created["output_files"] == {}
    assert result["outputs"] == {}
    assert result["output_files"] == {}
    assert result["selection_reason"] == "close scores"


def test_transcribe_route_still_exists() -> None:
    paths = {route.path for route in app.routes if hasattr(route, "path")}

    assert "/api/transcribe" in paths
