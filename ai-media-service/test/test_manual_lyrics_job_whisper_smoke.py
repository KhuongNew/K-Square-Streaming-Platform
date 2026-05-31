from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = SERVICE_ROOT.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord  # noqa: E402
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402
from scripts import manual_lyrics_job_whisper_smoke as smoke  # noqa: E402


class FakeProvider:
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


def make_args(
    audio_path: Path,
    *,
    mode: str = smoke.MODE_AI_ONLY,
    lyrics_text: str | None = None,
    lyrics_file: str | None = None,
    requested_outputs: str = "srt,vtt,lrc,json",
) -> argparse.Namespace:
    return argparse.Namespace(
        audio_path=str(audio_path),
        mode=mode,
        lyrics_text=lyrics_text,
        lyrics_file=lyrics_file,
        model="medium",
        language=None,
        device="auto",
        compute_type=None,
        profile="lyrics_vad_off",
        requested_outputs=requested_outputs,
        preview_result=False,
    )


def make_audio(tmp_path: Path) -> Path:
    audio_path = tmp_path / "song.mp3"
    audio_path.write_bytes(b"fake audio")
    return audio_path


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


def test_help_smoke_does_not_load_model() -> None:
    script = SERVICE_ROOT / "scripts" / "manual_lyrics_job_whisper_smoke.py"

    result = subprocess.run(
        [sys.executable, str(script), "--help"],
        cwd=PROJECT_ROOT,
        text=True,
        capture_output=True,
        check=False,
    )

    assert result.returncode == 0
    assert "--audio-path" in result.stdout
    assert "Whisper model" in result.stdout


def test_align_external_requires_lyrics_text_or_file(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    code, message = smoke.run_smoke(
        make_args(audio_path, mode=smoke.MODE_ALIGN_EXTERNAL),
        provider_builder=lambda args: FakeProvider(timeline([])),
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
    )

    assert code == 2
    assert "requires --lyrics-text or --lyrics-file" in message


def test_ai_only_rejects_lyrics_input(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    code, message = smoke.run_smoke(
        make_args(audio_path, mode=smoke.MODE_AI_ONLY, lyrics_text="hello"),
        provider_builder=lambda args: FakeProvider(timeline([])),
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
    )

    assert code == 2
    assert "ai_only mode does not accept" in message


def test_ai_only_mode_with_fake_provider_creates_output_files(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    provider = FakeProvider(timeline([("Hello", 0.0, 0.3), ("world.", 0.3, 0.8)]))

    code, message = smoke.run_smoke(
        make_args(audio_path, mode=smoke.MODE_AI_ONLY, requested_outputs="srt,json"),
        provider_builder=lambda args: provider,
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
        task_id_factory=lambda: "manual-test",
    )

    assert code == 0
    assert len(provider.calls) == 1
    assert "route: AI_ONLY" in message
    assert "low_confidence: False" in message
    assert "srt: outputs/manual-test/result.srt" in message
    assert (tmp_path / "outputs" / "manual-test" / "result.srt").is_file()
    assert (tmp_path / "outputs" / "manual-test" / "result.json").is_file()


def test_align_external_mode_with_fake_provider_creates_output_files(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    provider = FakeProvider(timeline([("hello", 0.0, 0.3), ("world", 0.3, 0.8)]))

    code, message = smoke.run_smoke(
        make_args(
            audio_path,
            mode=smoke.MODE_ALIGN_EXTERNAL,
            lyrics_text="hello world",
            requested_outputs="lrc",
        ),
        provider_builder=lambda args: provider,
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
        task_id_factory=lambda: "manual-align",
    )

    assert code == 0
    assert "route: ALIGN_EXTERNAL_LYRICS" in message
    assert "lrc: outputs/manual-align/result.lrc" in message
    assert (tmp_path / "outputs" / "manual-align" / "result.lrc").is_file()


def test_align_external_can_read_lyrics_file(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    lyrics_file = tmp_path / "lyrics.txt"
    lyrics_file.write_text("hello world", encoding="utf-8")
    provider = FakeProvider(timeline([("hello", 0.0, 0.3), ("world", 0.3, 0.8)]))

    code, message = smoke.run_smoke(
        make_args(
            audio_path,
            mode=smoke.MODE_ALIGN_EXTERNAL,
            lyrics_file=str(lyrics_file),
            requested_outputs="srt",
        ),
        provider_builder=lambda args: provider,
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
        task_id_factory=lambda: "manual-file",
    )

    assert code == 0
    assert "srt: outputs/manual-file/result.srt" in message


def test_provider_failure_returns_controlled_error(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    provider = FakeProvider(None, error=RuntimeError("engine down"))

    code, message = smoke.run_smoke(
        make_args(audio_path),
        provider_builder=lambda args: provider,
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
    )

    assert code == 2
    assert "Whisper provider failed: engine down" in message


def test_provider_none_returns_controlled_error(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    provider = FakeProvider(None)

    code, message = smoke.run_smoke(
        make_args(audio_path),
        provider_builder=lambda args: provider,
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
    )

    assert code == 2
    assert "Whisper timeline unavailable" in message


def test_no_outputs_returns_nonzero_and_does_not_persist_empty_files(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    provider = FakeProvider(WhisperWordTimeline(words=[], has_word_timestamps=True))

    code, message = smoke.run_smoke(
        make_args(audio_path, requested_outputs="srt"),
        provider_builder=lambda args: provider,
        storage=OutputStorage(base_output_dir=tmp_path / "outputs"),
        task_id_factory=lambda: "manual-empty",
    )

    assert code == 3
    assert "no outputs were generated" in message
    assert not (tmp_path / "outputs" / "manual-empty").exists()
