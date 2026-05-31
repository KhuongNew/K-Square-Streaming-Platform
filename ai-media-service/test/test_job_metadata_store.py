from __future__ import annotations

import sqlite3
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.database.job_metadata import (  # noqa: E402
    LyricsJobMetadata,
    LyricsJobMetadataStore,
    TABLE_NAME,
)


def test_job_metadata_store_saves_and_reads_completed_job(tmp_path: Path) -> None:
    store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    metadata = LyricsJobMetadata(
        task_id="task-1",
        status="COMPLETED",
        progress=100,
        current_stage="subtitle_done",
        selected_route="DIRECT_LRC",
        audio_sha256="sha256",
        duration_seconds=120.5,
        title="Bài hát",
        artist="Ca sĩ",
        query_source="explicit",
        query_confidence=1.0,
        request_signature="signature-1",
        cache_hit=True,
        source_task_id="source-task",
        selected_candidate={"title": "Bài hát", "confidence_score": 0.98},
        confidence_report=[{"final_confidence": 0.98}],
        output_files={"srt": "outputs/task-1/result.srt"},
        quality_report_path="outputs/task-1/quality_report.json",
        warnings=["cleaned blank lines"],
        completed_at="2026-05-31T00:00:01+00:00",
    )

    store.save(metadata)
    loaded = store.get("task-1")

    assert loaded is not None
    assert loaded.status == "COMPLETED"
    assert loaded.selected_route == "DIRECT_LRC"
    assert loaded.title == "Bài hát"
    assert loaded.artist == "Ca sĩ"
    assert loaded.selected_candidate == {"title": "Bài hát", "confidence_score": 0.98}
    assert loaded.confidence_report == [{"final_confidence": 0.98}]
    assert loaded.output_files == {"srt": "outputs/task-1/result.srt"}
    assert loaded.warnings == ["cleaned blank lines"]
    assert loaded.request_signature == "signature-1"
    assert loaded.cache_hit is True
    assert loaded.source_task_id == "source-task"


def test_job_metadata_store_upserts_by_task_id(tmp_path: Path) -> None:
    store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    store.save(
        LyricsJobMetadata(
            task_id="same-task",
            status="PROCESSING",
            progress=5,
            current_stage="task_created",
            created_at="2026-05-31T00:00:00+00:00",
            updated_at="2026-05-31T00:00:00+00:00",
        )
    )
    store.save(
        LyricsJobMetadata(
            task_id="same-task",
            status="COMPLETED",
            progress=100,
            current_stage="subtitle_done",
            selected_route="AI_ONLY",
            created_at="2026-05-31T00:01:00+00:00",
            updated_at="2026-05-31T00:01:00+00:00",
        )
    )

    loaded = store.get("same-task")

    assert loaded is not None
    assert loaded.status == "COMPLETED"
    assert loaded.progress == 100
    assert loaded.created_at == "2026-05-31T00:00:00+00:00"
    assert loaded.updated_at == "2026-05-31T00:01:00+00:00"


def test_job_metadata_store_finds_completed_job_by_signature(tmp_path: Path) -> None:
    store = LyricsJobMetadataStore(tmp_path / "jobs.db")
    store.save(
        LyricsJobMetadata(
            task_id="older",
            status="COMPLETED",
            audio_sha256="audio",
            request_signature="signature",
            updated_at="2026-05-31T00:00:00+00:00",
            completed_at="2026-05-31T00:00:00+00:00",
        )
    )
    store.save(
        LyricsJobMetadata(
            task_id="newer",
            status="COMPLETED",
            audio_sha256="audio",
            request_signature="signature",
            updated_at="2026-05-31T00:01:00+00:00",
            completed_at="2026-05-31T00:01:00+00:00",
        )
    )
    store.save(
        LyricsJobMetadata(
            task_id="different",
            status="COMPLETED",
            audio_sha256="audio",
            request_signature="other",
        )
    )

    loaded = store.find_completed_by_signature(
        audio_sha256="audio",
        request_signature="signature",
    )

    assert loaded is not None
    assert loaded.task_id == "newer"


def test_job_metadata_store_migrates_batch_14_schema(tmp_path: Path) -> None:
    db_path = tmp_path / "jobs.db"
    with sqlite3.connect(str(db_path)) as connection:
        connection.execute(
            f"""
            CREATE TABLE {TABLE_NAME} (
                task_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                progress INTEGER NOT NULL DEFAULT 0,
                current_stage TEXT,
                selected_route TEXT,
                audio_sha256 TEXT,
                duration_seconds REAL,
                title TEXT,
                artist TEXT,
                query_source TEXT,
                query_confidence REAL,
                selected_candidate_json TEXT,
                confidence_report_json TEXT,
                output_files_json TEXT,
                quality_report_path TEXT,
                warnings_json TEXT,
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                completed_at TEXT
            )
            """
        )
        connection.execute(
            f"""
            INSERT INTO {TABLE_NAME} (
                task_id, status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?)
            """,
            (
                "legacy-metadata",
                "COMPLETED",
                "2026-05-31T00:00:00+00:00",
                "2026-05-31T00:00:00+00:00",
            ),
        )
        connection.commit()

    loaded = LyricsJobMetadataStore(db_path).get("legacy-metadata")

    assert loaded is not None
    assert loaded.request_signature is None
    assert loaded.cache_hit is False
    assert loaded.source_task_id is None


def test_job_metadata_store_saves_failed_job(tmp_path: Path) -> None:
    store = LyricsJobMetadataStore(tmp_path / "jobs.db")

    store.save(
        LyricsJobMetadata(
            task_id="failed-task",
            status="FAILED",
            progress=100,
            current_stage="task_failed",
            error="planner failed",
        )
    )

    loaded = store.get("failed-task")

    assert loaded is not None
    assert loaded.status == "FAILED"
    assert loaded.error == "planner failed"
    assert loaded.output_files == {}
    assert loaded.warnings == []


def test_job_metadata_store_does_not_store_subtitle_contents(tmp_path: Path) -> None:
    db_path = tmp_path / "jobs.db"
    store = LyricsJobMetadataStore(db_path)

    store.save(
        LyricsJobMetadata(
            task_id="paths-only",
            status="COMPLETED",
            output_files={"srt": "outputs/paths-only/result.srt"},
        )
    )

    with sqlite3.connect(str(db_path)) as connection:
        row = connection.execute(
            f"SELECT output_files_json FROM {TABLE_NAME} WHERE task_id = ?",
            ("paths-only",),
        ).fetchone()

    assert row is not None
    assert "outputs/paths-only/result.srt" in row[0]
    assert "00:00:01,000 --> 00:00:02,000" not in row[0]
    assert "Hello lyric line" not in row[0]


def test_job_metadata_store_handles_invalid_json_defensively(tmp_path: Path) -> None:
    db_path = tmp_path / "jobs.db"
    store = LyricsJobMetadataStore(db_path)
    store.save(LyricsJobMetadata(task_id="bad-json", status="COMPLETED"))

    with sqlite3.connect(str(db_path)) as connection:
        connection.execute(
            f"""
            UPDATE {TABLE_NAME}
            SET selected_candidate_json = ?,
                confidence_report_json = ?,
                output_files_json = ?,
                warnings_json = ?
            WHERE task_id = ?
            """,
            ("{bad", "{bad", "{bad", "{bad", "bad-json"),
        )
        connection.commit()

    loaded = store.get("bad-json")

    assert loaded is not None
    assert loaded.selected_candidate is None
    assert loaded.confidence_report == []
    assert loaded.output_files == {}
    assert loaded.warnings == []
