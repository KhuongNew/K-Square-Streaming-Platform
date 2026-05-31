from __future__ import annotations

import json
import logging
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from typing import Any

from ai_lyric_system.core.paths import get_database_path as resolve_database_path
from ai_lyric_system.database.cache_models import CacheIdentity


DB_FILENAME = "local_transcripts.db"
logger = logging.getLogger(__name__)


def _create_cache_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS LyricsCache (
            cache_key TEXT PRIMARY KEY,
            audio_hash TEXT NOT NULL,
            config_hash TEXT NOT NULL,
            json_result TEXT NOT NULL,
            created_at TIMESTAMP NOT NULL
        )
        """
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_lyrics_cache_audio_hash ON LyricsCache(audio_hash)"
    )


def _migrate_legacy_schema(connection: sqlite3.Connection) -> None:
    table_exists = connection.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='LyricsCache'"
    ).fetchone()
    if table_exists is None:
        _create_cache_table(connection)
        return

    columns = {
        row[1] for row in connection.execute("PRAGMA table_info(LyricsCache)").fetchall()
    }
    if "cache_key" in columns:
        _create_cache_table(connection)
        return

    if {"audio_hash", "json_result", "created_at"}.issubset(columns):
        connection.execute("ALTER TABLE LyricsCache RENAME TO LyricsCache_legacy")
        _create_cache_table(connection)
        connection.execute(
            """
            INSERT INTO LyricsCache (cache_key, audio_hash, config_hash, json_result, created_at)
            SELECT audio_hash || '_legacy', audio_hash, 'legacy', json_result, created_at
            FROM LyricsCache_legacy
            """
        )
        connection.execute("DROP TABLE LyricsCache_legacy")
        connection.commit()
        return

    connection.execute("DROP TABLE LyricsCache")
    _create_cache_table(connection)
    connection.commit()


def get_database_path() -> Path:
    return resolve_database_path()


def _get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(str(get_database_path()))
    _migrate_legacy_schema(connection)
    return connection


def get_cached_lyrics(cache_key: str) -> dict[str, Any] | None:
    try:
        with closing(_get_connection()) as connection:
            row = connection.execute(
                "SELECT json_result FROM LyricsCache WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
    except sqlite3.Error as exc:
        logger.warning("Khong the doc SQLite cache, bo qua cache: %s", exc)
        return None

    if row is None:
        return None

    try:
        return json.loads(row[0])
    except json.JSONDecodeError as exc:
        logger.warning("Cache JSON bi loi, bo qua cache cho key %s: %s", cache_key, exc)
        return None


def build_future_cache_key(audio_sha256: str, config_hash: str) -> str:
    return CacheIdentity(audio_sha256=audio_sha256, config_hash=config_hash).cache_key


def get_cached_lyrics_by_hashes(
    audio_sha256: str,
    config_hash: str,
) -> dict[str, Any] | None:
    return get_cached_lyrics(build_future_cache_key(audio_sha256, config_hash))


def save_to_cache(
    cache_key: str,
    audio_hash: str,
    config_hash: str,
    json_payload: dict[str, Any],
) -> None:
    created_at = datetime.utcnow().isoformat(timespec="seconds")
    json_result = json.dumps(json_payload, ensure_ascii=False)

    try:
        with closing(_get_connection()) as connection:
            connection.execute(
                """
                INSERT INTO LyricsCache (cache_key, audio_hash, config_hash, json_result, created_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET
                    audio_hash = excluded.audio_hash,
                    config_hash = excluded.config_hash,
                    json_result = excluded.json_result,
                    created_at = excluded.created_at
                """,
                (cache_key, audio_hash, config_hash, json_result, created_at),
            )
            connection.commit()
    except sqlite3.Error as exc:
        logger.warning("Khong the ghi SQLite cache, tiep tuc khong cache: %s", exc)


def save_to_cache_by_hashes(
    audio_sha256: str,
    config_hash: str,
    json_payload: dict[str, Any],
) -> None:
    cache_key = build_future_cache_key(audio_sha256, config_hash)
    save_to_cache(cache_key, audio_sha256, config_hash, json_payload)


def get_cache_schema_info() -> dict[str, Any]:
    try:
        with closing(_get_connection()) as connection:
            columns = [
                {"name": row[1], "type": row[2]}
                for row in connection.execute("PRAGMA table_info(LyricsCache)").fetchall()
            ]
            row_count = connection.execute("SELECT COUNT(*) FROM LyricsCache").fetchone()[0]
            return {
                "database_path": str(get_database_path()),
                "table": "LyricsCache",
                "columns": columns,
                "row_count": row_count,
            }
    except sqlite3.Error as exc:
        logger.warning("Khong the doc schema SQLite cache: %s", exc)
        return {
            "database_path": str(get_database_path()),
            "table": "LyricsCache",
            "columns": [],
            "row_count": None,
        }
