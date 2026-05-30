from __future__ import annotations

import hashlib
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.database.hasher import (  # noqa: E402
    generate_audio_hash,
    generate_audio_sha256,
    generate_config_hash,
    generate_stable_config_hash,
)


def test_audio_md5_hash_remains_deterministic(tmp_path: Path) -> None:
    payload = b"small audio fixture"
    file_path = tmp_path / "sample.bin"
    file_path.write_bytes(payload)

    assert generate_audio_hash(file_path) == hashlib.md5(payload).hexdigest()


def test_audio_sha256_hash_is_available(tmp_path: Path) -> None:
    payload = b"small audio fixture"
    file_path = tmp_path / "sample.bin"
    file_path.write_bytes(payload)

    assert generate_audio_sha256(file_path) == hashlib.sha256(payload).hexdigest()


def test_config_hash_is_stable_for_key_order() -> None:
    left = {"model": "medium", "beam_size": 5, "vad": False}
    right = {"vad": False, "beam_size": 5, "model": "medium"}

    assert generate_config_hash(left) == generate_config_hash(right)
    assert generate_stable_config_hash(left) == generate_stable_config_hash(right)
