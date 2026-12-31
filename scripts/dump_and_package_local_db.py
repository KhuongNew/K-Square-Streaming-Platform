"""Verify local uploads, update DB media_files to LOCAL driver, and export full MySQL dump
for auth_db, media_core_db, payment_db, search_db into Data/database_dump/ksquare_full_dump.sql.
"""
from __future__ import annotations

import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCAL_UPLOADS = ROOT / "media-core-service" / "storage" / "uploads"
DUMP_DIR = ROOT / "Data" / "database_dump"
DUMP_FILE = DUMP_DIR / "ksquare_full_dump.sql"


def run_mysql(sql: str, db: str = "media_core_db") -> str:
    p = subprocess.run(
        [
            "docker", "compose", "exec", "-T", "mysql", "sh", "-c",
            f'mysql --default-character-set=utf8mb4 -N -B -uroot -p"$MYSQL_ROOT_PASSWORD" {db}',
        ],
        cwd=str(ROOT),
        input=sql.encode("utf-8"),
        capture_output=True,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", errors="replace").strip())
    return p.stdout.decode("utf-8", errors="replace")


def main() -> None:
    t0 = time.time()
    print("[1] Updating media_core_db.media_files -> storage_type='LOCAL', storage_driver='local'...")
    run_mysql("""
UPDATE media_files
SET storage_type = 'LOCAL',
    storage_driver = 'local',
    storage_path = object_key,
    storage_url = CONCAT('/app/storage/uploads/', object_key),
    updated_at = NOW()
WHERE status = 'ACTIVE'
  AND object_key IS NOT NULL
  AND object_key <> '';
""")

    # Verify DB keys exist locally
    keys = []
    for line in run_mysql(
        "SELECT object_key FROM media_files WHERE status='ACTIVE' AND object_key IS NOT NULL AND object_key <> '';"
    ).splitlines():
        if line.strip():
            keys.append(line.strip())
    for line in run_mysql(
        "SELECT avatar_object_key FROM artists WHERE avatar_object_key IS NOT NULL AND avatar_object_key <> '';"
    ).splitlines():
        if line.strip():
            keys.append(line.strip())
    for line in run_mysql(
        "SELECT cover_object_key FROM albums WHERE cover_object_key IS NOT NULL AND cover_object_key <> '';"
    ).splitlines():
        if line.strip():
            keys.append(line.strip())

    present = sum(1 for k in keys if (LOCAL_UPLOADS / k).exists() and (LOCAL_UPLOADS / k).stat().st_size > 0)
    missing = [k for k in keys if not ((LOCAL_UPLOADS / k).exists() and (LOCAL_UPLOADS / k).stat().st_size > 0)]
    print(f"[2] Local media asset check: {present}/{len(keys)} present on disk.")
    if missing:
        print(f"    Missing ({len(missing)}), first 10: {missing[:10]}")

    print(f"[3] Dumping all 4 databases -> {DUMP_FILE} ...")
    DUMP_DIR.mkdir(parents=True, exist_ok=True)
    with DUMP_FILE.open("wb") as out_f:
        p = subprocess.run(
            [
                "docker", "compose", "exec", "-T", "mysql", "sh", "-c",
                'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --default-character-set=utf8mb4 '
                '--single-transaction --routines --triggers --hex-blob '
                '--databases auth_db media_core_db payment_db search_db',
            ],
            cwd=str(ROOT),
            stdout=out_f,
            stderr=subprocess.PIPE,
        )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", errors="replace"))
    size_mb = DUMP_FILE.stat().st_size / (1024 * 1024)
    print(f"    Dump complete: {DUMP_FILE} ({size_mb:.2f} MB) in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
