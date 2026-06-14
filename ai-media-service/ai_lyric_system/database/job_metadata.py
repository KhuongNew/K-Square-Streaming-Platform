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
    request_signature: str | None = None
    cache_hit: bool = False
    source_task_id: str | None = None
    selected_candidate: dict[str, Any] | None = None
    confidence_report: list[dict[str, Any]] = field(default_factory=list)
    output_files: dict[str, str] = field(default_factory=dict)
    quality_report_path: str | None = None
    warnings: list[str] = field(default_factory=list)
    error: str | None = None
    failure_code: str | None = None
    started_at: str | None = None
    attempt_count: int = 0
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
                    request_signature,
                    cache_hit,
                    source_task_id,
                    selected_candidate_json,
                    confidence_report_json,
                    output_files_json,
                    quality_report_path,
                    warnings_json,
                    error,
                    failure_code,
                    started_at,
                    attempt_count,
                    created_at,
                    updated_at,
                    completed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                    request_signature = excluded.request_signature,
                    cache_hit = excluded.cache_hit,
                    source_task_id = excluded.source_task_id,
                    selected_candidate_json = excluded.selected_candidate_json,
                    confidence_report_json = excluded.confidence_report_json,
                    output_files_json = excluded.output_files_json,
                    quality_report_path = excluded.quality_report_path,
                    warnings_json = excluded.warnings_json,
                    error = excluded.error,
                    failure_code = excluded.failure_code,
                    started_at = COALESCE({TABLE_NAME}.started_at, excluded.started_at),
                    attempt_count = MAX({TABLE_NAME}.attempt_count, excluded.attempt_count),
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
                    metadata.request_signature,
                    int(metadata.cache_hit),
                    metadata.source_task_id,
                    _json_dumps_or_none(metadata.selected_candidate),
                    _json_dumps_or_none(metadata.confidence_report),
                    _json_dumps_or_none(metadata.output_files),
                    metadata.quality_report_path,
                    _json_dumps_or_none(metadata.warnings),
                    metadata.error,
                    metadata.failure_code,
                    metadata.started_at,
                    metadata.attempt_count,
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
                    request_signature,
                    cache_hit,
                    source_task_id,
                    selected_candidate_json,
                    confidence_report_json,
                    output_files_json,
                    quality_report_path,
                    warnings_json,
                    error,
                    failure_code,
                    started_at,
                    attempt_count,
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
            request_signature=row[11],
            cache_hit=bool(row[12]),
            source_task_id=row[13],
            selected_candidate=_json_loads(row[14], default=None),
            confidence_report=_json_loads(row[15], default=[]),
            output_files=_json_loads(row[16], default={}),
            quality_report_path=row[17],
            warnings=_json_loads(row[18], default=[]),
            error=row[19],
            failure_code=row[20],
            started_at=row[21],
            attempt_count=row[22],
            created_at=row[23],
            updated_at=row[24],
            completed_at=row[25],
        )

    def claim_for_execution(self, task_id: str, *, allow_reclaim: bool = False) -> str:
        self._ensure_parent_dir()
        with closing(sqlite3.connect(str(self.database_path), timeout=30)) as connection:
            _create_table(connection)
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                f"SELECT status FROM {TABLE_NAME} WHERE task_id = ?",
                (task_id,),
            ).fetchone()
            if row is None:
                connection.rollback()
                return "missing"
            if row[0] == "COMPLETED":
                connection.rollback()
                return "completed"
            if row[0] in {"STARTED", "PROCESSING"} and not allow_reclaim:
                connection.rollback()
                return "running"
            now = _utc_now_iso()
            connection.execute(
                f"""
                UPDATE {TABLE_NAME}
                SET status = 'STARTED',
                    current_stage = 'started',
                    progress = CASE WHEN progress < 1 THEN 1 ELSE progress END,
                    started_at = COALESCE(started_at, ?),
                    attempt_count = attempt_count + 1,
                    error = NULL,
                    failure_code = NULL,
                    updated_at = ?
                WHERE task_id = ?
                """,
                (now, now, task_id),
            )
            connection.commit()
            return "claimed"

    def update_progress(
        self,
        task_id: str,
        *,
        status: str,
        stage: str,
        progress: int,
        error: str | None = None,
        failure_code: str | None = None,
    ) -> None:
        self._ensure_parent_dir()
        bounded = max(0, min(100 if status == "COMPLETED" else 99, int(progress)))
        with closing(sqlite3.connect(str(self.database_path), timeout=30)) as connection:
            _create_table(connection)
            connection.execute(
                f"""
                UPDATE {TABLE_NAME}
                SET status = ?,
                    current_stage = ?,
                    progress = CASE WHEN progress > ? THEN progress ELSE ? END,
                    error = ?,
                    failure_code = ?,
                    updated_at = ?,
                    completed_at = CASE
                        WHEN ? IN ('COMPLETED', 'FAILED') THEN COALESCE(completed_at, ?)
                        ELSE completed_at
                    END
                WHERE task_id = ?
                """,
                (
                    status,
                    stage,
                    bounded,
                    bounded,
                    error,
                    failure_code,
                    _utc_now_iso(),
                    status,
                    _utc_now_iso(),
                    task_id,
                ),
            )
            connection.commit()

    def find_completed_by_signature(
        self,
        *,
        audio_sha256: str,
        request_signature: str,
    ) -> LyricsJobMetadata | None:
        self._ensure_parent_dir()
        with closing(sqlite3.connect(str(self.database_path))) as connection:
            _create_table(connection)
            row = connection.execute(
                f"""
                SELECT task_id
                FROM {TABLE_NAME}
                WHERE audio_sha256 = ?
                  AND request_signature = ?
                  AND status = 'COMPLETED'
                ORDER BY completed_at DESC, updated_at DESC
                LIMIT 1
                """,
                (audio_sha256, request_signature),
            ).fetchone()

        if row is None:
            return None
        return self.get(row[0])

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
            request_signature TEXT,
            cache_hit INTEGER NOT NULL DEFAULT 0,
            source_task_id TEXT,
            selected_candidate_json TEXT,
            confidence_report_json TEXT,
            output_files_json TEXT,
            quality_report_path TEXT,
            warnings_json TEXT,
            error TEXT,
            failure_code TEXT,
            started_at TEXT,
            attempt_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            completed_at TEXT
        )
        """
    )
    connection.execute(
        f"CREATE INDEX IF NOT EXISTS idx_{TABLE_NAME}_status ON {TABLE_NAME}(status)"
    )
    _ensure_columns(connection)
    connection.execute(
        f"""
        CREATE INDEX IF NOT EXISTS idx_{TABLE_NAME}_cache_lookup
        ON {TABLE_NAME}(audio_sha256, request_signature, status)
        """
    )


def _ensure_columns(connection: sqlite3.Connection) -> None:
    columns = {
        row[1] for row in connection.execute(f"PRAGMA table_info({TABLE_NAME})").fetchall()
    }
    migrations = {
        "request_signature": "ALTER TABLE {table} ADD COLUMN request_signature TEXT",
        "cache_hit": "ALTER TABLE {table} ADD COLUMN cache_hit INTEGER NOT NULL DEFAULT 0",
        "source_task_id": "ALTER TABLE {table} ADD COLUMN source_task_id TEXT",
        "failure_code": "ALTER TABLE {table} ADD COLUMN failure_code TEXT",
        "started_at": "ALTER TABLE {table} ADD COLUMN started_at TEXT",
        "attempt_count": "ALTER TABLE {table} ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0",
    }
    for column_name, statement in migrations.items():
        if column_name not in columns:
            connection.execute(statement.format(table=TABLE_NAME))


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
