from __future__ import annotations

import logging
import re
from pathlib import Path

from ai_lyric_system.ai_worker.errors import AIJobError
from ai_lyric_system.audio.audio_probe import AudioProbeResult, probe_audio
from ai_lyric_system.config.settings import ServiceSettings, load_settings


logger = logging.getLogger(__name__)

SUPPORTED_CODECS = {
    "aac",
    "flac",
    "mp3",
    "opus",
    "pcm",
    "vorbis",
}
SUPPORTED_CONTAINERS = {
    "aac",
    "adts",
    "flac",
    "m4a",
    "matroska",
    "mov",
    "mp3",
    "mp4",
    "mpeg",
    "ogg",
    "oga",
    "opus",
    "wav",
    "wave",
    "webm",
}
CODEC_ALIASES = {
    "libmp3lame": "mp3",
    "mp3adu": "mp3",
    "mp3float": "mp3",
    "mp3on4": "mp3",
    "mp4a": "aac",
}


def _normalize_identifier(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = re.sub(r"[^a-z0-9_]+", "", str(value).strip().lower())
    return normalized or None


def _normalize_codec(value: str | None) -> str | None:
    codec = _normalize_identifier(value)
    if codec is None:
        return None
    if codec.startswith("pcm_"):
        return "pcm"
    return CODEC_ALIASES.get(codec, codec)


def _normalize_containers(value: str | None) -> set[str]:
    if not value:
        return set()
    return {
        normalized
        for part in str(value).split(",")
        if (normalized := _normalize_identifier(part))
    }


def _probe_value(probe: AudioProbeResult, *names: str):
    for name in names:
        value = getattr(probe, name, None)
        if value is not None:
            return value
    return None


def _is_supported_probe(probe: AudioProbeResult) -> tuple[bool, str | None, set[str]]:
    codec = _normalize_codec(_probe_value(probe, "codec", "codec_name"))
    codec_type = _normalize_identifier(_probe_value(probe, "codec_type"))
    containers = _normalize_containers(_probe_value(probe, "format_name"))
    has_supported_container = not containers or bool(containers & SUPPORTED_CONTAINERS)
    return (
        codec_type == "audio"
        and codec in SUPPORTED_CODECS
        and has_supported_container,
        codec,
        containers,
    )


def validate_audio_input(
    path: Path,
    settings: ServiceSettings | None = None,
) -> AudioProbeResult:
    settings = settings or load_settings()
    if not path.is_file():
        raise AIJobError("INPUT_NOT_FOUND", "Audio source was not found")
    size = path.stat().st_size
    if size <= 0:
        raise AIJobError("AUDIO_UNSUPPORTED", "Audio source is empty")
    if size > settings.max_audio_bytes:
        raise AIJobError("AUDIO_TOO_LARGE", "Audio exceeds the configured size limit")

    try:
        probe = probe_audio(path)
    except Exception as exc:
        raise AIJobError(
            "AUDIO_UNSUPPORTED",
            "Audio could not be decoded or probed",
        ) from exc

    supported, codec, containers = _is_supported_probe(probe)
    logger.info(
        "Audio probe codec=%s container=%s sample_rate=%s channels=%s",
        codec or "unknown",
        ",".join(sorted(containers)) or "unknown",
        _probe_value(probe, "sample_rate"),
        _probe_value(probe, "channels"),
    )
    if not supported:
        raise AIJobError("AUDIO_UNSUPPORTED", "Audio codec is not supported")
    if probe.duration_seconds is None or probe.duration_seconds <= 0:
        raise AIJobError("AUDIO_UNSUPPORTED", "Audio duration is unavailable or invalid")
    if probe.duration_seconds > settings.max_audio_duration_seconds:
        raise AIJobError("AUDIO_TOO_LONG", "Audio exceeds the configured duration limit")
    return probe
