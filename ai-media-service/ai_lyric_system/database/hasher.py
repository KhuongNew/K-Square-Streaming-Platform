from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any


def _generate_file_hash(file_path: Path, algorithm: str, chunk_size: int = 8192) -> str:
    digest = hashlib.new(algorithm)
    with file_path.open("rb") as audio_file:
        while chunk := audio_file.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def generate_audio_hash(file_path: Path, chunk_size: int = 8192) -> str:
    return _generate_file_hash(file_path, "md5", chunk_size)


def generate_audio_sha256(file_path: Path, chunk_size: int = 8192) -> str:
    return _generate_file_hash(file_path, "sha256", chunk_size)


def generate_config_hash(config: dict[str, Any]) -> str:
    return generate_stable_config_hash(config)


def generate_stable_config_hash(config: dict[str, Any], *, algorithm: str = "md5") -> str:
    canonical_payload = json.dumps(
        config,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.new(algorithm, canonical_payload.encode("utf-8")).hexdigest()
