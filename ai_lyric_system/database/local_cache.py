from __future__ import annotations

import json
import logging
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from typing import Any


DB_FILENAME = "local_transcripts.db"
logger = logging.getLogger(__name__)


def get_database_path() -> Path:
    return (Path.cwd() / DB_FILENAME).resolve()


def _get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(str(get_database_path()))
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS LyricsCache (
            audio_hash TEXT PRIMARY KEY,
            json_result TEXT NOT NULL,
            created_at TIMESTAMP NOT NULL
        )
        """
    )
    return connection


def get_cached_lyrics(audio_hash: str) -> dict[str, Any] | None:
    try:
        with closing(_get_connection()) as connection:
            row = connection.execute(
                "SELECT json_result FROM LyricsCache WHERE audio_hash = ?",
                (audio_hash,),
            ).fetchone()
    except sqlite3.Error as exc:
        logger.warning("Khong the doc SQLite cache, bo qua cache: %s", exc)
        return None

    if row is None:
        return None

    try:
        return json.loads(row[0])
    except json.JSONDecodeError as exc:
        logger.warning("Cache JSON bi loi, bo qua cache cho hash %s: %s", audio_hash, exc)
        return None


def save_to_cache(audio_hash: str, json_payload: dict[str, Any]) -> None:
    created_at = datetime.utcnow().isoformat(timespec="seconds")
    json_result = json.dumps(json_payload, ensure_ascii=False)

    try:
        with closing(_get_connection()) as connection:
            connection.execute(
                """
                INSERT INTO LyricsCache (audio_hash, json_result, created_at)
                VALUES (?, ?, ?)
                ON CONFLICT(audio_hash) DO UPDATE SET
                    json_result = excluded.json_result,
                    created_at = excluded.created_at
                """,
                (audio_hash, json_result, created_at),
            )
            connection.commit()
    except sqlite3.Error as exc:
        logger.warning("Khong the ghi SQLite cache, tiep tuc khong cache: %s", exc)
