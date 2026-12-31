"""Sync updated local inbox files (scripts/audio_inbox, covers_inbox, artists_inbox, albums_inbox)
directly into media-core-service/storage/uploads/ and update MySQL metadata (no R2 needed).
"""
from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
LOCAL_UPLOADS = ROOT_DIR / "media-core-service" / "storage" / "uploads"
AUDIO_INBOX = ROOT_DIR / "scripts" / "audio_inbox"
COVERS_INBOX = ROOT_DIR / "scripts" / "covers_inbox"
ARTISTS_INBOX = ROOT_DIR / "scripts" / "artists_inbox"
ALBUMS_INBOX = ROOT_DIR / "scripts" / "albums_inbox"

IMAGE_MIME = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def get_mp3_duration(path: Path) -> float | None:
    try:
        from mutagen.mp3 import MP3
        return round(float(MP3(str(path)).info.length), 3)
    except Exception:
        return None


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run_mysql(sql: str) -> str:
    p = subprocess.run(
        [
            "docker", "compose", "exec", "-T", "mysql", "sh", "-c",
            'mysql --default-character-set=utf8mb4 -N -B -uroot -p"$MYSQL_ROOT_PASSWORD" media_core_db',
        ],
        cwd=str(ROOT_DIR),
        input=sql.encode("utf-8"),
        capture_output=True,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", errors="replace").strip())
    return p.stdout.decode("utf-8", errors="replace")


def query_media_files_map(file_type: str) -> dict[int, dict]:
    out = run_mysql(
        f"SELECT media_item_id, id, object_key, COALESCE(file_size, 0), COALESCE(checksum, '') "
        f"FROM media_files WHERE file_type = '{file_type}' AND status = 'ACTIVE';"
    )
    mapping = {}
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 5:
            mapping[int(parts[0])] = {
                "file_id": int(parts[1]),
                "object_key": parts[2],
                "file_size": int(parts[3] or 0),
                "checksum": parts[4],
            }
    return mapping


def query_artists_map() -> dict[int, dict]:
    out = run_mysql(
        "SELECT id, COALESCE(avatar_object_key, ''), COALESCE(avatar_size_bytes, 0), "
        "COALESCE(cover_object_key, ''), COALESCE(cover_size_bytes, 0) FROM artists;"
    )
    mapping = {}
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 5:
            mapping[int(parts[0])] = {
                "avatar_key": parts[1],
                "avatar_size": int(parts[2] or 0),
                "cover_key": parts[3],
                "cover_size": int(parts[4] or 0),
            }
    return mapping


def query_albums_map() -> dict[int, dict]:
    out = run_mysql("SELECT id, COALESCE(cover_object_key, ''), COALESCE(cover_size_bytes, 0) FROM albums;")
    mapping = {}
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 3:
            mapping[int(parts[0])] = {
                "cover_key": parts[1],
                "cover_size": int(parts[2] or 0),
            }
    return mapping


def collect_image_files(folder: Path, only_ids: set[int]) -> dict[int, tuple[Path, str, str]]:
    found = {}
    if not folder.is_dir():
        return found
    for p in sorted(folder.iterdir()):
        if not p.is_file():
            continue
        ext_low = p.suffix.lower()
        if ext_low not in IMAGE_MIME or not p.stem.isdigit():
            continue
        eid = int(p.stem)
        if only_ids and eid not in only_ids:
            continue
        found[eid] = (p, IMAGE_MIME[ext_low], ext_low)
    return found


def main() -> None:
    ALBUMS_INBOX.mkdir(parents=True, exist_ok=True)
    only_ids = {int(arg) for arg in sys.argv[1:] if arg.isdigit()}
    sql_lines: list[str] = []
    counts = {"audio": 0, "cover": 0, "artist": 0, "album": 0}

    # 1. Audio
    audio_map = query_media_files_map("AUDIO")
    if AUDIO_INBOX.is_dir():
        for p in sorted(AUDIO_INBOX.iterdir()):
            if p.suffix.lower() != ".mp3" or not p.stem.isdigit():
                continue
            mid = int(p.stem)
            if (only_ids and mid not in only_ids) or mid not in audio_map:
                continue
            info = audio_map[mid]
            size = p.stat().st_size
            dest = LOCAL_UPLOADS / info["object_key"]
            if dest.exists() and size == info["file_size"] and not only_ids:
                continue
            sha = sha256_file(p)
            if dest.exists() and sha == info["checksum"]:
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, dest)
            dur = get_mp3_duration(p)
            key = info["object_key"]
            sql_lines.append(
                f"UPDATE media_files SET file_size = {size}, checksum = '{sha}', "
                f"storage_type = 'LOCAL', storage_driver = 'local', storage_path = '{key}', "
                f"storage_url = '/app/storage/uploads/{key}', updated_at = NOW() "
                f"WHERE id = {info['file_id']};"
            )
            if dur:
                sql_lines.append(f"UPDATE media_items SET duration_seconds = {dur} WHERE id = {mid};")
            counts["audio"] += 1
            print(f"  [AUDIO]  ID {mid} -> {dest}")

    # 2. Song covers
    cover_map = query_media_files_map("COVER_IMAGE")
    for mid, (p, mime, _ext) in collect_image_files(COVERS_INBOX, only_ids).items():
        if mid not in cover_map:
            continue
        info = cover_map[mid]
        size = p.stat().st_size
        dest = LOCAL_UPLOADS / info["object_key"]
        if dest.exists() and size == info["file_size"] and not only_ids:
            continue
        sha = sha256_file(p)
        if dest.exists() and sha == info["checksum"]:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, dest)
        key = info["object_key"]
        sql_lines.append(
            f"UPDATE media_files SET file_size = {size}, mime_type = '{mime}', checksum = '{sha}', "
            f"storage_type = 'LOCAL', storage_driver = 'local', storage_path = '{key}', "
            f"storage_url = '/app/storage/uploads/{key}', updated_at = NOW() "
            f"WHERE id = {info['file_id']};"
        )
        counts["cover"] += 1
        print(f"  [COVER]  Bai {mid} -> {dest}")

    # 3. Artist images
    artists_map = query_artists_map()
    for aid, (p, mime, ext) in collect_image_files(ARTISTS_INBOX, only_ids).items():
        if aid not in artists_map:
            continue
        info = artists_map[aid]
        size = p.stat().st_size
        av_key = info["avatar_key"] or f"images/artists/{aid}/avatar{ext}"
        cv_key = info["cover_key"] or f"images/artists/{aid}/cover{ext}"
        av_dest = LOCAL_UPLOADS / av_key
        cv_dest = LOCAL_UPLOADS / cv_key
        if av_dest.exists() and size == info["avatar_size"] and not only_ids:
            continue
        av_dest.parent.mkdir(parents=True, exist_ok=True)
        cv_dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, av_dest)
        shutil.copy2(p, cv_dest)
        sql_lines.append(
            f"UPDATE artists SET image_url = '/api/media/artists/{aid}/avatar', "
            f"avatar_object_key = '{av_key}', avatar_mime_type = '{mime}', avatar_size_bytes = {size}, "
            f"cover_url = '/api/media/artists/{aid}/cover', "
            f"cover_object_key = '{cv_key}', cover_mime_type = '{mime}', cover_size_bytes = {size}, "
            f"updated_at = NOW() WHERE id = {aid};"
        )
        counts["artist"] += 1
        print(f"  [ARTIST] Ca si {aid} -> {av_dest}")

    # 4. Album covers
    albums_map = query_albums_map()
    for alid, (p, mime, ext) in collect_image_files(ALBUMS_INBOX, only_ids).items():
        if alid not in albums_map:
            continue
        info = albums_map[alid]
        size = p.stat().st_size
        cv_key = info["cover_key"] or f"images/albums/{alid}/cover{ext}"
        cv_dest = LOCAL_UPLOADS / cv_key
        if cv_dest.exists() and size == info["cover_size"] and not only_ids:
            continue
        cv_dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, cv_dest)
        sql_lines.append(
            f"UPDATE albums SET cover_url = '/api/media/albums/{alid}/cover', "
            f"cover_object_key = '{cv_key}', cover_mime_type = '{mime}', cover_size_bytes = {size}, "
            f"updated_at = NOW() WHERE id = {alid};"
        )
        counts["album"] += 1
        print(f"  [ALBUM]  Album {alid} -> {cv_dest}")

    if not sql_lines:
        print("Tat ca file audio va anh local deu da dong bo.")
        return

    run_mysql("\n".join(sql_lines) + "\n")
    print(
        f"Hoan tat dong bo local! {counts['audio']} audio, {counts['cover']} anh bia, "
        f"{counts['artist']} anh ca si, {counts['album']} anh album."
    )


if __name__ == "__main__":
    main()
