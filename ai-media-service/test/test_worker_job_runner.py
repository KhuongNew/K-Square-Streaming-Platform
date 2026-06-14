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


class FakeSharedState:
    def __init__(self) -> None:
        self.values = {}
        self.claimed = set()

    def save(self, metadata):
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


def execution_payload(task_id: str = "job-1") -> dict:
    return {
        "execution_spec_version": 1,
        "task_id": task_id,
        "input_source": {"type": "media_core", "file_id": 42},
        "requested_outputs": "lrc,json",
        "profile": "quality",
    }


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
        execution_payload(),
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
        execution_payload(),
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
            execution_payload(),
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
            {
                "duration_seconds": 11.0,
                "codec": "mp3",
                "codec_type": "audio",
                "format_name": "mp3",
            },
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
            {
                "duration_seconds": 1.0,
                "codec": "exe",
                "codec_type": "audio",
                "format_name": "data",
            },
        )(),
    )
    with pytest.raises(AIJobError) as error:
        audio_validation.validate_audio_input(audio, settings)
    assert error.value.code == "AUDIO_UNSUPPORTED"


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
        execution_payload("smoke-job"),
        settings=settings,
        metadata_store=store,
        acquirer=FakeAcquirer(audio),
    )

    assert result["status"] == "COMPLETED"
    assert set(result["output_files"]) == {"lrc", "json"}
    assert (tmp_path / "outputs" / "smoke-job" / "result.lrc").is_file()
    assert not audio.exists()


def test_worker_seeds_separate_sqlite_from_execution_spec_and_shared_state(
    monkeypatch,
    tmp_path: Path,
) -> None:
    task_id = "cross-runtime-job"
    api_store = LyricsJobMetadataStore(tmp_path / "api.db")
    worker_store = LyricsJobMetadataStore(tmp_path / "worker.db")
    shared_state = FakeSharedState()
    api_metadata = LyricsJobMetadata(
        task_id=task_id,
        status="QUEUED",
        title="Stored song",
    )
    api_store.save(api_metadata)
    shared_state.save(api_metadata)
    audio = tmp_path / "input.wav"
    audio.write_bytes(b"audio")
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

    assert worker_store.get(task_id) is None
    result = run_lyrics_job(
        execution_payload(task_id),
        settings=settings,
        metadata_store=worker_store,
        state_store=shared_state,
        acquirer=FakeAcquirer(audio),
    )

    assert result["status"] == "COMPLETED"
    assert worker_store.get(task_id).status == "COMPLETED"
    assert api_store.get(task_id).status == "QUEUED"
    assert shared_state.get(task_id)["status"] == "COMPLETED"


@pytest.mark.parametrize(
    "payload",
    [
        {"task_id": "missing-source", "requested_outputs": "lrc"},
        {
            "task_id": "bad-output",
            "input_source": {"type": "media_core", "file_id": 42},
            "requested_outputs": "exe",
        },
        {
            "task_id": "bad-file",
            "input_source": {"type": "media_core", "file_id": 0},
            "requested_outputs": "lrc",
        },
    ],
)
def test_runner_rejects_missing_or_malformed_execution_spec(payload) -> None:
    with pytest.raises(AIJobError) as error:
        run_lyrics_job(payload)

    assert error.value.code == "EXECUTION_SPEC_INVALID"
