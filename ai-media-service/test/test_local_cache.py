from __future__ import annotations

import json
import sqlite3
import sys
from datetime import datetime
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.database import local_cache  # noqa: E402


def test_legacy_cache_save_and_read_still_work(monkeypatch: object, tmp_path: Path) -> None:
    db_path = tmp_path / "local_transcripts.db"
    monkeypatch.setattr(local_cache, "get_database_path", lambda: db_path)

    payload = {"segments": [{"text": "hello", "start": 0.0, "end": 1.0}]}
    local_cache.save_to_cache("cache-key", "md5hash", "confighash", payload)

    assert local_cache.get_cached_lyrics("cache-key") == payload


def test_future_sha_cache_helpers_use_existing_table(
    monkeypatch: object,
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "local_transcripts.db"
    monkeypatch.setattr(local_cache, "get_database_path", lambda: db_path)

    payload = {"source_type": "ai_only"}
    local_cache.save_to_cache_by_hashes("sha256hash", "confighash", payload)

    assert local_cache.get_cached_lyrics_by_hashes("sha256hash", "confighash") == payload
    assert local_cache.build_future_cache_key("sha256hash", "confighash") == (
        "sha256hash_confighash"
    )


def test_legacy_schema_migration_preserves_rows(
    monkeypatch: object,
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "local_transcripts.db"
    monkeypatch.setattr(local_cache, "get_database_path", lambda: db_path)

    payload = {"legacy": True}
    connection = sqlite3.connect(db_path)
    connection.execute(
        """
        CREATE TABLE LyricsCache (
            audio_hash TEXT PRIMARY KEY,
            json_result TEXT NOT NULL,
            created_at TIMESTAMP NOT NULL
        )
        """
    )
    connection.execute(
        "INSERT INTO LyricsCache (audio_hash, json_result, created_at) VALUES (?, ?, ?)",
        ("legacyhash", json.dumps(payload), datetime.utcnow().isoformat()),
    )
    connection.commit()
    connection.close()

    assert local_cache.get_cached_lyrics("legacyhash_legacy") == payload

    schema = local_cache.get_cache_schema_info()
    assert [column["name"] for column in schema["columns"]] == [
        "cache_key",
        "audio_hash",
        "config_hash",
        "json_result",
        "created_at",
    ]
    assert schema["row_count"] == 1
