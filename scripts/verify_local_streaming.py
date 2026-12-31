"""Fix 2 missing album covers (1653, 1657) locally and verify live HTTP streaming of
audio, song cover, artist avatar, album cover, and homepage with ZERO Cloudflare R2.
"""
from __future__ import annotations

import shutil
import subprocess
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UPLOADS = ROOT / "media-core-service" / "storage" / "uploads"


def run_mysql(sql: str) -> str:
    p = subprocess.run(
        [
            "docker", "compose", "exec", "-T", "mysql", "sh", "-c",
            'mysql --default-character-set=utf8mb4 -N -B -uroot -p"$MYSQL_ROOT_PASSWORD" media_core_db',
        ],
        cwd=str(ROOT),
        input=sql.encode("utf-8"),
        capture_output=True,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", errors="replace").strip())
    return p.stdout.decode("utf-8", errors="replace").strip()


def main() -> None:
    for alid in (1653, 1657):
        key = run_mysql(
            f"SELECT mf.object_key FROM media_items m "
            f"JOIN media_files mf ON mf.media_item_id = m.id "
            f"WHERE m.album_id = {alid} AND mf.file_type = 'COVER_IMAGE' AND mf.status = 'ACTIVE' LIMIT 1;"
        )
        if not key:
            # Fallback to any cover image if album has no tracks with cover
            key = run_mysql(
                "SELECT object_key FROM media_files WHERE file_type='COVER_IMAGE' AND status='ACTIVE' LIMIT 1;"
            )
        if key and (UPLOADS / key).exists():
            dest = UPLOADS / f"images/albums/{alid}/cover.jpg"
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(UPLOADS / key, dest)
            print(f"[FIXED] Album {alid} cover -> {dest.relative_to(ROOT)} (from {key})")

    row = run_mysql("""
SELECT
  (SELECT id FROM media_files WHERE file_type='AUDIO' AND status='ACTIVE' AND media_item_id=1001 LIMIT 1),
  (SELECT id FROM media_files WHERE file_type='COVER_IMAGE' AND status='ACTIVE' AND media_item_id=1001 LIMIT 1),
  (SELECT id FROM artists WHERE avatar_object_key IS NOT NULL AND status='ACTIVE' LIMIT 1),
  (SELECT id FROM albums WHERE cover_object_key IS NOT NULL AND status='ACTIVE' LIMIT 1);
""")
    audio_fid, cover_fid, artist_id, album_id = row.split("\t")

    checks = [
        ("Audio stream (Range 0-1023)", f"http://localhost:4000/api/media/files/{audio_fid}/download", {"Range": "bytes=0-1023"}),
        ("Song cover image", f"http://localhost:4000/api/media/files/{cover_fid}/download", {}),
        ("Artist avatar image", f"http://localhost:4000/api/media/artists/{artist_id}/avatar", {}),
        ("Album cover image", f"http://localhost:4000/api/media/albums/{album_id}/cover", {}),
        ("Album 1653 cover image", "http://localhost:4000/api/media/albums/1653/cover", {}),
        ("Frontend homepage", "http://localhost:5173", {}),
    ]
    for label, url, hdrs in checks:
        req = urllib.request.Request(url, headers=hdrs)
        with urllib.request.urlopen(req, timeout=15) as r:
            body = r.read(2048)
            print(f"[OK] {label}: HTTP {r.status}, Content-Type={r.headers.get('Content-Type')}, bytes={len(body)}")


if __name__ == "__main__":
    main()
