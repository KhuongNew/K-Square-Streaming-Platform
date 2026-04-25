from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any


def generate_audio_hash(file_path: Path, chunk_size: int = 8192) -> str:
    md5 = hashlib.md5()
    with file_path.open("rb") as audio_file:
        while chunk := audio_file.read(chunk_size):
            md5.update(chunk)
    return md5.hexdigest()


def generate_config_hash(config: dict[str, Any]) -> str:
    canonical_payload = json.dumps(
        config,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.md5(canonical_payload.encode("utf-8")).hexdigest()
