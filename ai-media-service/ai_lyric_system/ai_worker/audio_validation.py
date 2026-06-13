from __future__ import annotations

from pathlib import Path

from ai_lyric_system.ai_worker.errors import AIJobError
from ai_lyric_system.audio.audio_probe import AudioProbeResult, probe_audio
from ai_lyric_system.config.settings import ServiceSettings, load_settings


SUPPORTED_CODECS = {
    "aac",
    "flac",
    "mp3",
    "mp4a",
    "opus",
    "pcm_s16le",
    "pcm_s24le",
    "vorbis",
}


def validate_audio_input(
    path: Path,
    settings: ServiceSettings | None = None,
) -> AudioProbeResult:
    settings = settings or load_settings()
    if not path.is_file():
        raise AIJobError("INPUT_NOT_FOUND", "Audio source was not found")
    size = path.stat().st_size
    if size <= 0:
        raise AIJobError("UNSUPPORTED_AUDIO", "Audio source is empty")
    if size > settings.max_audio_bytes:
        raise AIJobError("AUDIO_TOO_LARGE", "Audio exceeds the configured size limit")

    try:
        probe = probe_audio(path)
    except Exception as exc:
        raise AIJobError(
            "UNSUPPORTED_AUDIO",
            "Audio could not be decoded or probed",
        ) from exc

    if not probe.codec or probe.codec.lower() not in SUPPORTED_CODECS:
        raise AIJobError("UNSUPPORTED_AUDIO", "Audio codec is not supported")
    if probe.duration_seconds is None or probe.duration_seconds <= 0:
        raise AIJobError("UNSUPPORTED_AUDIO", "Audio duration is unavailable or invalid")
    if probe.duration_seconds > settings.max_audio_duration_seconds:
        raise AIJobError("AUDIO_TOO_LONG", "Audio exceeds the configured duration limit")
    return probe
