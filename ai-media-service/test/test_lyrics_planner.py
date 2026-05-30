from __future__ import annotations

import hashlib
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.audio.audio_probe import AudioProbeResult  # noqa: E402
from ai_lyric_system.lyrics.providers import LyricsCandidate  # noqa: E402
from ai_lyric_system.lyrics.route_decision import RouteType  # noqa: E402
from ai_lyric_system.orchestration.lyrics_planner import (  # noqa: E402
    LyricsPlanRequest,
    LyricsPlanningService,
)


class FakeProvider:
    def __init__(self, candidates: list[LyricsCandidate] | None = None, error: Exception | None = None) -> None:
        self.candidates = candidates or []
        self.error = error
        self.called = False

    def search(
        self,
        title: str,
        artist: str | None = None,
        duration_seconds: float | None = None,
    ) -> list[LyricsCandidate]:
        self.called = True
        if self.error is not None:
            raise self.error
        return self.candidates

    def get_candidate(self, candidate_id: str) -> LyricsCandidate | None:
        return None


def fake_probe(_: Path) -> AudioProbeResult:
    return AudioProbeResult(
        duration_seconds=120.0,
        sample_rate=44_100,
        channels=2,
        codec="mp3",
    )


def make_audio_file(tmp_path: Path) -> Path:
    audio_path = tmp_path / "song.mp3"
    audio_path.write_bytes(b"fake audio")
    return audio_path


def synced_candidate(**overrides: object) -> LyricsCandidate:
    values = {
        "provider_name": "lrclib",
        "source_id": "1",
        "title": "Song",
        "artist": "Artist",
        "duration_seconds": 120.0,
        "synced_lyrics": "[00:01.00]Hello world\n[00:03.00]Sing again",
        "plain_lyrics": "Hello world\nSing again",
    }
    values.update(overrides)
    return LyricsCandidate(**values)


def planner(provider: FakeProvider) -> LyricsPlanningService:
    return LyricsPlanningService(audio_probe_func=fake_probe, provider=provider)


def test_cache_hit_route_skips_provider(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)
    provider = FakeProvider([synced_candidate()])

    result = planner(provider).plan(
        LyricsPlanRequest(audio_path=audio_path, title="Song", artist="Artist", cache_hit=True)
    )

    assert result.selected_route == RouteType.CACHE_HIT
    assert provider.called is False
    assert result.audio_sha256 == hashlib.sha256(b"fake audio").hexdigest()
    assert result.outputs == {}


def test_direct_lrc_route_formats_requested_outputs(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)

    result = planner(FakeProvider([synced_candidate()])).plan(
        LyricsPlanRequest(
            audio_path=audio_path,
            title="Song",
            artist="Artist",
            requested_outputs=["srt", "vtt", "lrc", "json"],
        )
    )

    assert result.selected_route == RouteType.DIRECT_LRC
    assert set(result.outputs) == {"srt", "vtt", "lrc", "json"}
    assert "00:00:01,000 -->" in result.outputs["srt"]
    assert result.outputs["vtt"].startswith("WEBVTT")
    assert "[00:01.00]Hello world" in result.outputs["lrc"]
    assert '"text": "Hello world"' in result.outputs["json"]
    assert result.warnings == []


def test_only_requested_outputs_are_generated(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)

    result = planner(FakeProvider([synced_candidate()])).plan(
        LyricsPlanRequest(
            audio_path=audio_path,
            title="Song",
            artist="Artist",
            requested_outputs=["lrc"],
        )
    )

    assert set(result.outputs) == {"lrc"}


def test_plain_lyrics_candidate_returns_alignment_needed_route(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)
    candidate = synced_candidate(synced_lyrics=None, plain_lyrics="Hello world")

    result = planner(FakeProvider([candidate])).plan(
        LyricsPlanRequest(audio_path=audio_path, title="Song", artist="Artist")
    )

    assert result.selected_route == RouteType.ALIGN_EXTERNAL_LYRICS
    assert result.outputs == {}


def test_no_candidates_returns_ai_only(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)

    result = planner(FakeProvider([])).plan(
        LyricsPlanRequest(audio_path=audio_path, title="Song", artist="Artist")
    )

    assert result.selected_route == RouteType.AI_ONLY
    assert result.outputs == {}


def test_provider_failure_falls_back_to_ai_only(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)

    result = planner(FakeProvider(error=RuntimeError("provider down"))).plan(
        LyricsPlanRequest(audio_path=audio_path, title="Song", artist="Artist")
    )

    assert result.selected_route == RouteType.AI_ONLY
    assert result.outputs == {}
    assert result.warnings == ["lyrics provider failed: provider down"]


def test_direct_lrc_formatting_failure_returns_warning(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)
    candidate = synced_candidate(synced_lyrics="[bad]")

    result = planner(FakeProvider([candidate])).plan(
        LyricsPlanRequest(audio_path=audio_path, title="Song", artist="Artist")
    )

    assert result.selected_route == RouteType.DIRECT_LRC
    assert result.outputs == {}
    assert result.warnings == ["direct LRC candidate did not produce subtitle lines"]


def test_direct_lrc_outputs_are_cleaned(tmp_path: Path) -> None:
    audio_path = make_audio_file(tmp_path)
    candidate = synced_candidate(
        synced_lyrics=(
            "[00:01.00]\n"
            "[00:02.00]Well\n"
            "[00:02.20]you only need the light\n"
            "[00:03.00]low\n"
            "[00:10.00]Second line"
        )
    )

    result = planner(FakeProvider([candidate])).plan(
        LyricsPlanRequest(
            audio_path=audio_path,
            title="Song",
            artist="Artist",
            requested_outputs=["srt", "vtt", "lrc", "json"],
        )
    )

    assert result.selected_route == RouteType.DIRECT_LRC
    assert "00:00:01" not in result.outputs["srt"]
    assert "[00:01.00]" not in result.outputs["lrc"]
    assert "Well you only need the light low" in result.outputs["srt"]
    assert '"text": ""' not in result.outputs["json"]
