from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.api_server.lyrics_jobs import (  # noqa: E402
    InMemoryLyricsJobStore,
    LyricsJobRecord,
)
from ai_lyric_system.api_server.main_api import (  # noqa: E402
    app,
    get_job_metadata_store,
    get_lyrics_job_store,
    get_output_storage,
)
from ai_lyric_system.database.job_metadata import (  # noqa: E402
    LyricsJobMetadata,
    LyricsJobMetadataStore,
)
from ai_lyric_system.storage.output_storage import OutputStorage  # noqa: E402


def setup_client(
    tmp_path: Path,
    *,
    job_store: InMemoryLyricsJobStore | None = None,
    metadata_store: LyricsJobMetadataStore | None = None,
) -> tuple[TestClient, InMemoryLyricsJobStore, LyricsJobMetadataStore, OutputStorage]:
    store = job_store or InMemoryLyricsJobStore()
    metadata = metadata_store or LyricsJobMetadataStore(tmp_path / "jobs.db")
    storage = OutputStorage(base_output_dir=tmp_path / "outputs")
    app.dependency_overrides[get_lyrics_job_store] = lambda: store
    app.dependency_overrides[get_job_metadata_store] = lambda: metadata
    app.dependency_overrides[get_output_storage] = lambda: storage
    return TestClient(app), store, metadata, storage


def clear_overrides() -> None:
    app.dependency_overrides.clear()


def write_output(storage: OutputStorage, task_id: str, output_format: str, content: str) -> str:
    stored = storage.persist_job_outputs(
        task_id=task_id,
        outputs={output_format: content},
    )
    return stored.files[output_format]


def create_memory_job(store: InMemoryLyricsJobStore, task_id: str, output_files: dict[str, str]) -> None:
    store._jobs[task_id] = LyricsJobRecord(
        task_id=task_id,
        status="COMPLETED",
        progress=100,
        current_stage="subtitle_done",
        output_files=output_files,
    )


def test_download_srt_from_in_memory_job(tmp_path: Path) -> None:
    client, store, _, storage = setup_client(tmp_path)
    try:
        path = write_output(storage, "task-srt", "srt", "1\n00:00:00,000 --> 00:00:01,000\nHi\n")
        create_memory_job(store, "task-srt", {"srt": path})

        response = client.get("/api/ai-media/lyrics/jobs/task-srt/outputs/srt")
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert response.text.replace("\r\n", "\n") == "1\n00:00:00,000 --> 00:00:01,000\nHi\n"
    assert response.headers["content-type"].startswith("application/x-subrip")


def test_download_vtt_lrc_and_json_from_in_memory_job(tmp_path: Path) -> None:
    client, store, _, storage = setup_client(tmp_path)
    try:
        vtt = write_output(storage, "task-multi", "vtt", "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi\n")
        lrc = write_output(storage, "task-multi", "lrc", "[00:00.00]Hi\n")
        json_path = write_output(storage, "task-multi", "json", '[{"text":"Hi"}]')
        create_memory_job(store, "task-multi", {"vtt": vtt, "lrc": lrc, "json": json_path})

        vtt_response = client.get("/api/ai-media/lyrics/jobs/task-multi/outputs/VTT")
        lrc_response = client.get("/api/ai-media/lyrics/jobs/task-multi/outputs/lrc")
        json_response = client.get("/api/ai-media/lyrics/jobs/task-multi/outputs/json")
    finally:
        clear_overrides()

    assert vtt_response.status_code == 200
    assert vtt_response.headers["content-type"].startswith("text/vtt")
    assert "WEBVTT" in vtt_response.text
    assert lrc_response.status_code == 200
    assert lrc_response.headers["content-type"].startswith("text/plain")
    assert lrc_response.text.replace("\r\n", "\n") == "[00:00.00]Hi\n"
    assert json_response.status_code == 200
    assert json_response.headers["content-type"].startswith("application/json")
    assert json_response.json() == [{"text": "Hi"}]


def test_download_from_sqlite_metadata_fallback(tmp_path: Path) -> None:
    client, _store, metadata, storage = setup_client(tmp_path)
    try:
        path = write_output(storage, "task-db", "srt", "1\n00:00:00,000 --> 00:00:01,000\nDB\n")
        metadata.save(
            LyricsJobMetadata(
                task_id="task-db",
                status="COMPLETED",
                output_files={"srt": path},
            )
        )

        response = client.get("/api/ai-media/lyrics/jobs/task-db/outputs/srt")
    finally:
        clear_overrides()

    assert response.status_code == 200
    assert "DB" in response.text


def test_unsupported_format_returns_400(tmp_path: Path) -> None:
    client, _, _, _ = setup_client(tmp_path)
    try:
        response = client.get("/api/ai-media/lyrics/jobs/task/outputs/txt")
    finally:
        clear_overrides()

    assert response.status_code == 400
    assert response.json()["detail"] == "Unsupported output format"


def test_missing_task_returns_404(tmp_path: Path) -> None:
    client, _, _, _ = setup_client(tmp_path)
    try:
        response = client.get("/api/ai-media/lyrics/jobs/missing/outputs/srt")
    finally:
        clear_overrides()

    assert response.status_code == 404


def test_missing_output_file_returns_404(tmp_path: Path) -> None:
    client, store, _, _ = setup_client(tmp_path)
    try:
        create_memory_job(store, "task-missing-file", {"srt": "outputs/task-missing-file/result.srt"})

        response = client.get("/api/ai-media/lyrics/jobs/task-missing-file/outputs/srt")
    finally:
        clear_overrides()

    assert response.status_code == 404
    assert response.json()["detail"] == "Output file not found"


def test_missing_format_returns_404(tmp_path: Path) -> None:
    client, store, _, storage = setup_client(tmp_path)
    try:
        path = write_output(storage, "task-missing-format", "srt", "SRT")
        create_memory_job(store, "task-missing-format", {"srt": path})

        response = client.get("/api/ai-media/lyrics/jobs/task-missing-format/outputs/vtt")
    finally:
        clear_overrides()

    assert response.status_code == 404


def test_unsafe_output_path_is_rejected(tmp_path: Path) -> None:
    client, store, _, _ = setup_client(tmp_path)
    try:
        create_memory_job(store, "task-unsafe", {"srt": "../outside/result.srt"})

        response = client.get("/api/ai-media/lyrics/jobs/task-unsafe/outputs/srt")
    finally:
        clear_overrides()

    assert response.status_code == 404
    assert "outside" not in response.text


def test_absolute_output_path_outside_output_dir_is_rejected(tmp_path: Path) -> None:
    client, store, _, _ = setup_client(tmp_path)
    try:
        create_memory_job(store, "task-absolute", {"srt": str(tmp_path / "outside.srt")})

        response = client.get("/api/ai-media/lyrics/jobs/task-absolute/outputs/srt")
    finally:
        clear_overrides()

    assert response.status_code == 404


def test_transcribe_route_still_exists() -> None:
    paths = {route.path for route in app.routes if hasattr(route, "path")}

    assert "/api/transcribe" in paths
