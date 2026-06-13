from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

import pytest


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.ai_worker.errors import AIJobError  # noqa: E402
from ai_lyric_system.ai_worker.input_acquisition import AcquiredInput  # noqa: E402
from ai_lyric_system.ai_worker.job_runner import run_lyrics_job  # noqa: E402
from ai_lyric_system.config.settings import load_settings  # noqa: E402
from ai_lyric_system.database.job_metadata import (  # noqa: E402
    LyricsJobMetadata,
    LyricsJobMetadataStore,
)
from ai_lyric_system.progress.events import ProgressEvent, ProgressStage  # noqa: E402
from ai_lyric_system.ai_worker import audio_validation  # noqa: E402


class FakeAcquirer:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.calls = 0

    def acquire(self, payload):
        self.calls += 1
        return AcquiredInput(self.path, True, "media_core")


class FailingAcquirer:
    def acquire(self, payload):
        raise AIJobError("INPUT_NOT_FOUND", "Audio source was not found")


def make_store(tmp_path: Path, task_id: str = "job-1") -> LyricsJobMetadataStore:
    store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    store.save(LyricsJobMetadata(task_id=task_id, status="QUEUED"))
    return store


def test_runner_persists_monotonic_progress_and_cleans_temporary_input(
    monkeypatch,
    tmp_path: Path,
) -> None:
    audio = tmp_path / "input.wav"
    audio.write_bytes(b"audio")
    store = make_store(tmp_path)

    monkeypatch.setattr(
        "ai_lyric_system.ai_worker.job_runner.validate_audio_input",
        lambda path, settings: type("Probe", (), {"duration_seconds": 1.0, "codec": "pcm_s16le"})(),
    )

    def fake_execute(payload, *, metadata_store, progress_emitter):
        progress_emitter.emit(ProgressEvent("job-1", "transcribing", 50))
        progress_emitter.emit(ProgressEvent("job-1", "transcribing", 40))
        metadata_store.update_progress(
            "job-1",
            status="COMPLETED",
            stage=ProgressStage.SUBTITLE_DONE.value,
            progress=100,
        )
        return {"task_id": "job-1", "status": "COMPLETED", "progress": 100}

    result = run_lyrics_job(
        {"task_id": "job-1"},
        settings=replace(load_settings(), temp_root=tmp_path),
        metadata_store=store,
        acquirer=FakeAcquirer(audio),
        execute_job=fake_execute,
    )

    metadata = store.get("job-1")
    assert result["status"] == "COMPLETED"
    assert metadata is not None
    assert metadata.progress == 100
    assert metadata.attempt_count == 1
    assert not audio.exists()


def test_runner_skips_completed_duplicate(monkeypatch, tmp_path: Path) -> None:
    store = make_store(tmp_path)
    store.update_progress(
        "job-1",
        status="COMPLETED",
        stage="subtitle_done",
        progress=100,
    )
    acquirer = FakeAcquirer(tmp_path / "unused")

    result = run_lyrics_job(
        {"task_id": "job-1"},
        metadata_store=store,
        acquirer=acquirer,
        execute_job=lambda *args, **kwargs: pytest.fail("must not execute"),
    )

    assert result["status"] == "COMPLETED"
    assert acquirer.calls == 0


def test_runner_persists_safe_failure_code(tmp_path: Path) -> None:
    store = make_store(tmp_path)

    with pytest.raises(AIJobError):
        run_lyrics_job(
            {"task_id": "job-1"},
            metadata_store=store,
            acquirer=FailingAcquirer(),
        )

    metadata = store.get("job-1")
    assert metadata is not None
    assert metadata.status == "FAILED"
    assert metadata.failure_code == "INPUT_NOT_FOUND"
    assert metadata.progress == 99


def test_audio_validation_rejects_unsupported_and_overlong_audio(
    monkeypatch,
    tmp_path: Path,
) -> None:
    audio = tmp_path / "input.bin"
    audio.write_bytes(b"audio")
    settings = replace(
        load_settings(),
        max_audio_bytes=100,
        max_audio_duration_seconds=10,
    )
    monkeypatch.setattr(
        audio_validation,
        "probe_audio",
        lambda path: type(
            "Probe",
            (),
            {"duration_seconds": 11.0, "codec": "mp3"},
        )(),
    )

    with pytest.raises(AIJobError) as error:
        audio_validation.validate_audio_input(audio, settings)
    assert error.value.code == "AUDIO_TOO_LONG"

    monkeypatch.setattr(
        audio_validation,
        "probe_audio",
        lambda path: type(
            "Probe",
            (),
            {"duration_seconds": 1.0, "codec": "exe"},
        )(),
    )
    with pytest.raises(AIJobError) as error:
        audio_validation.validate_audio_input(audio, settings)
    assert error.value.code == "UNSUPPORTED_AUDIO"


def test_contract_smoke_mode_persists_requested_artifacts(
    monkeypatch,
    tmp_path: Path,
) -> None:
    audio = tmp_path / "input.wav"
    audio.write_bytes(b"audio")
    store = make_store(tmp_path, "smoke-job")
    settings = replace(
        load_settings(),
        temp_root=tmp_path,
        output_dir=tmp_path / "outputs",
        mock_processing_enabled=True,
    )
    monkeypatch.setattr(
        "ai_lyric_system.ai_worker.job_runner.validate_audio_input",
        lambda path, settings: type(
            "Probe",
            (),
            {"duration_seconds": 1.0, "codec": "pcm_s16le"},
        )(),
    )

    result = run_lyrics_job(
        {"task_id": "smoke-job", "requested_outputs": "lrc,json"},
        settings=settings,
        metadata_store=store,
        acquirer=FakeAcquirer(audio),
    )

    assert result["status"] == "COMPLETED"
    assert set(result["output_files"]) == {"lrc", "json"}
    assert (tmp_path / "outputs" / "smoke-job" / "result.lrc").is_file()
    assert not audio.exists()
