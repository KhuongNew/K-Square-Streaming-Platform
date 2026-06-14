from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import av


@dataclass(frozen=True)
class AudioProbeResult:
    duration_seconds: float | None
    sample_rate: int | None
    channels: int | None
    codec: str | None
    codec_type: str | None = None
    format_name: str | None = None


def _stream_duration_seconds(stream: object) -> float | None:
    duration = getattr(stream, "duration", None)
    time_base = getattr(stream, "time_base", None)
    if duration is None or time_base is None:
        return None
    return float(duration * time_base)


def probe_audio(audio_path: Path) -> AudioProbeResult:
    with av.open(str(audio_path)) as container:
        audio_streams = list(getattr(container.streams, "audio", []))
        stream = audio_streams[0] if audio_streams else None
        codec_context = getattr(stream, "codec_context", None) if stream is not None else None

        duration_seconds = _stream_duration_seconds(stream) if stream is not None else None
        if duration_seconds is None and getattr(container, "duration", None) is not None:
            duration_seconds = float(container.duration / 1_000_000)

        return AudioProbeResult(
            duration_seconds=duration_seconds,
            sample_rate=getattr(codec_context, "sample_rate", None),
            channels=getattr(codec_context, "channels", None),
            codec=getattr(codec_context, "name", None),
            codec_type=getattr(stream, "type", None),
            format_name=getattr(getattr(container, "format", None), "name", None),
        )
