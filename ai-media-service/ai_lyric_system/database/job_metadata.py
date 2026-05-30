from __future__ import annotations

import json
import sqlite3
from contextlib import closing
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from ai_lyric_system.core.paths import get_database_path


TABLE_NAME = "lyrics_job_metadata"


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


@dataclass(frozen=True)
class LyricsJobMetadata:
    task_id: str
    status: str
    progress: int = 0
    current_stage: str | None = None
    selected_route: str | None = None
    audio_sha256: str | None = None
    duration_seconds: float | None = None
    title: str | None = None
    artist: str | None = None
    query_source: str | None = None
    query_confidence: float | None = None
    selected_candidate: dict[str, Any] | None = None
    confidence_report: list[dict[str, Any]] = field(default_factory=list)
    output_files: dict[str, str] = field(default_factory=dict)
    quality_report_path: str | None = None
    warnings: list[str] = field(default_factory=list)
    error: str | None = None
    created_at: str = field(default_factory=_utc_now_iso)
    updated_at: str = field(default_factory=_utc_now_iso)
    completed_at: str | None = None


class LyricsJobMetadataStore:
    def __init__(self, database_path: Path | None = None) -> None:
        self.database_path = database_path or get_database_path()

    def save(self, metadata: LyricsJobMetadata) -> None:
        self._ensure_parent_dir()
        with closing(sqlite3.connect(str(self.database_path))) as connection:
            _create_table(connection)
            existing_created_at = self._get_created_at(connection, metadata.task_id)
            created_at = existing_created_at or metadata.created_at
            connection.execute(
                f"""
                INSERT INTO {TABLE_NAME} (
                    task_id,
                    status,
                    progress,
                    current_stage,
                    selected_route,
                    audio_sha256,
                    duration_seconds,
                    title,
                    artist,
                    query_source,
                    query_confidence,
                    selected_candidate_json,
                    confidence_report_json,
                    output_files_json,
                    quality_report_path,
                    warnings_json,
                    error,
                    created_at,
                    updated_at,
                    completed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(task_id) DO UPDATE SET
                    status = excluded.status,
                    progress = excluded.progress,
                    current_stage = excluded.current_stage,
                    selected_route = excluded.selected_route,
                    audio_sha256 = excluded.audio_sha256,
                    duration_seconds = excluded.duration_seconds,
                    title = excluded.title,
                    artist = excluded.artist,
                    query_source = excluded.query_source,
                    query_confidence = excluded.query_confidence,
                    selected_candidate_json = excluded.selected_candidate_json,
                    confidence_report_json = excluded.confidence_report_json,
                    output_files_json = excluded.output_files_json,
                    quality_report_path = excluded.quality_report_path,
                    warnings_json = excluded.warnings_json,
                    error = excluded.error,
                    created_at = {TABLE_NAME}.created_at,
                    updated_at = excluded.updated_at,
                    completed_at = excluded.completed_at
                """,
                (
                    metadata.task_id,
                    metadata.status,
                    metadata.progress,
                    metadata.current_stage,
                    metadata.selected_route,
                    metadata.audio_sha256,
                    metadata.duration_seconds,
                    metadata.title,
                    metadata.artist,
                    metadata.query_source,
                    metadata.query_confidence,
                    _json_dumps_or_none(metadata.selected_candidate),
                    _json_dumps_or_none(metadata.confidence_report),
                    _json_dumps_or_none(metadata.output_files),
                    metadata.quality_report_path,
                    _json_dumps_or_none(metadata.warnings),
                    metadata.error,
                    created_at,
                    metadata.updated_at,
                    metadata.completed_at,
                ),
            )
            connection.commit()

    def get(self, task_id: str) -> LyricsJobMetadata | None:
        self._ensure_parent_dir()
        with closing(sqlite3.connect(str(self.database_path))) as connection:
            _create_table(connection)
            row = connection.execute(
                f"""
                SELECT
                    task_id,
                    status,
                    progress,
                    current_stage,
                    selected_route,
                    audio_sha256,
                    duration_seconds,
                    title,
                    artist,
                    query_source,
                    query_confidence,
                    selected_candidate_json,
                    confidence_report_json,
                    output_files_json,
                    quality_report_path,
                    warnings_json,
                    error,
                    created_at,
                    updated_at,
                    completed_at
                FROM {TABLE_NAME}
                WHERE task_id = ?
                """,
                (task_id,),
            ).fetchone()

        if row is None:
            return None

        return LyricsJobMetadata(
            task_id=row[0],
            status=row[1],
            progress=row[2],
            current_stage=row[3],
            selected_route=row[4],
            audio_sha256=row[5],
            duration_seconds=row[6],
            title=row[7],
            artist=row[8],
            query_source=row[9],
            query_confidence=row[10],
            selected_candidate=_json_loads(row[11], default=None),
            confidence_report=_json_loads(row[12], default=[]),
            output_files=_json_loads(row[13], default={}),
            quality_report_path=row[14],
            warnings=_json_loads(row[15], default=[]),
            error=row[16],
            created_at=row[17],
            updated_at=row[18],
            completed_at=row[19],
        )

    def _ensure_parent_dir(self) -> None:
        self.database_path.parent.mkdir(parents=True, exist_ok=True)

    def _get_created_at(self, connection: sqlite3.Connection, task_id: str) -> str | None:
        row = connection.execute(
            f"SELECT created_at FROM {TABLE_NAME} WHERE task_id = ?",
            (task_id,),
        ).fetchone()
        return row[0] if row is not None else None


def _create_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        f"""
        CREATE TABLE IF NOT EXISTS {TABLE_NAME} (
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
        f"CREATE INDEX IF NOT EXISTS idx_{TABLE_NAME}_status ON {TABLE_NAME}(status)"
    )


def _json_dumps_or_none(value: Any) -> str | None:
    if value is None:
        return None
    return json.dumps(value, ensure_ascii=False)


def _json_loads(value: str | None, *, default: Any) -> Any:
    if value is None or value == "":
        return default
    try:
        return json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return default

