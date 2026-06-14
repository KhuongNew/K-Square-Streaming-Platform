from __future__ import annotations

import sys
from fractions import Fraction
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.audio import audio_probe  # noqa: E402


class FakeCodecContext:
    sample_rate = 44_100
    channels = 2
    name = "mp3"


class FakeStream:
    duration = 441_000
    time_base = Fraction(1, 44_100)
    codec_context = FakeCodecContext()
    type = "audio"


class FakeStreams:
    audio = [FakeStream()]


class FakeContainer:
    streams = FakeStreams()
    duration = 10_000_000
    format = type("Format", (), {"name": "mp3"})()

    @property
    def metadata(self) -> dict[str, str]:
        raise AssertionError("audio probe must not read container metadata")

    def __enter__(self) -> "FakeContainer":
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        return None


def test_probe_audio_reads_technical_stream_fields(monkeypatch: object, tmp_path: Path) -> None:
    audio_path = tmp_path / "sample.mp3"
    audio_path.write_bytes(b"fake")

    monkeypatch.setattr(audio_probe.av, "open", lambda _: FakeContainer())

    result = audio_probe.probe_audio(audio_path)

    assert result.duration_seconds == 10.0
    assert result.sample_rate == 44_100
    assert result.channels == 2
    assert result.codec == "mp3"
    assert result.codec_type == "audio"
    assert result.format_name == "mp3"


def test_probe_audio_falls_back_to_container_duration(
    monkeypatch: object,
    tmp_path: Path,
) -> None:
    audio_path = tmp_path / "sample.wav"
    audio_path.write_bytes(b"fake")

    class StreamWithoutDuration(FakeStream):
        duration = None

    class StreamsWithoutDuration:
        audio = [StreamWithoutDuration()]

    class ContainerWithoutStreamDuration(FakeContainer):
        streams = StreamsWithoutDuration()

    monkeypatch.setattr(audio_probe.av, "open", lambda _: ContainerWithoutStreamDuration())

    result = audio_probe.probe_audio(audio_path)

    assert result.duration_seconds == 10.0
