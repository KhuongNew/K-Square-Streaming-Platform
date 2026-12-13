from __future__ import annotations

import hashlib
import re
from pathlib import Path
from urllib.parse import urlsplit


PROTOCOL_VERSION = 1
CHUNK_BYTES = 4 * 1024 * 1024  # 4 MiB
MAX_AUDIO_BYTES = 100 * 1024 * 1024  # 100 MiB
MAX_RESULT_BYTES = 16 * 1024 * 1024  # 16 MiB

SESSION_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{32,256}$")
JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
TRYCLOUDFLARE_RE = re.compile(
    r"^https://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com/?$"
)
LOOPBACK_RE = re.compile(r"^http://127\.0\.0\.1:[1-9][0-9]{0,4}/?$")

ALLOWED_WHISPER_MODELS = (
    "small",
    "medium",
    "large-v2",
    "large-v3",
    "large-v3-turbo",
)


def validate_session_url(value: str, *, allow_loopback: bool = False) -> str:
    if not isinstance(value, str):
        raise ValueError("Session URL must be a string")
    raw = value.strip()
    if not raw:
        raise ValueError("Session URL is required")
    parsed = urlsplit(raw)
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Session URL must not include credentials, query, or fragment")

    is_trycloudflare = bool(TRYCLOUDFLARE_RE.fullmatch(raw))
    is_loopback = allow_loopback and bool(LOOPBACK_RE.fullmatch(raw))
    if not (is_trycloudflare or is_loopback):
        if allow_loopback:
            raise ValueError(
                "Use an HTTPS *.trycloudflare.com URL (or http://127.0.0.1:<port> for local loopback)"
            )
        raise ValueError("Use an HTTPS *.trycloudflare.com session URL")

    return raw.rstrip("/")


def validate_session_key(value: str) -> str:
    if not isinstance(value, str):
        raise ValueError("Session key must be a string")
    cleaned = value.strip()
    if not SESSION_KEY_RE.fullmatch(cleaned):
        raise ValueError(
            "Session key must be 32-256 characters using only A-Z, a-z, 0-9, '_' or '-'"
        )
    return cleaned


def validate_whisper_model(value: str) -> str:
    if not isinstance(value, str):
        raise ValueError("Whisper model must be a string")
    cleaned = value.strip()
    if cleaned not in ALLOWED_WHISPER_MODELS:
        raise ValueError(
            f"Unsupported Whisper model '{cleaned}'. Allowed: {', '.join(ALLOWED_WHISPER_MODELS)}"
        )
    return cleaned


def validate_job_id(value: str) -> str:
    if not isinstance(value, str) or not JOB_ID_RE.fullmatch(value):
        raise ValueError("Invalid job_id format")
    return value


def bytes_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while True:
            block = stream.read(1024 * 1024)
            if not block:
                break
            digest.update(block)
    return digest.hexdigest()
