from __future__ import annotations

import hashlib
from pathlib import Path


def generate_audio_hash(file_path: Path, chunk_size: int = 8192) -> str:
    md5 = hashlib.md5()
    with file_path.open("rb") as audio_file:
        while chunk := audio_file.read(chunk_size):
            md5.update(chunk)
    return md5.hexdigest()
