from __future__ import annotations

import sys
import logging
from dataclasses import replace
from pathlib import Path

import pytest


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.ai_worker import audio_validation  # noqa: E402
from ai_lyric_system.ai_worker.errors import AIJobError  # noqa: E402
from ai_lyric_system.audio.audio_probe import AudioProbeResult  # noqa: E402
from ai_lyric_system.config.settings import load_settings  # noqa: E402


def make_audio(tmp_path: Path) -> Path:
    path = tmp_path / "voice_preview_brian.mp3"
    path.write_bytes(b"valid-audio-placeholder")
    return path


def settings():
    return replace(
        load_settings(),
        max_audio_bytes=43_904,
        max_audio_duration_seconds=10,
    )


def test_valid_mp3_ffprobe_shape_is_accepted(
    monkeypatch,
    tmp_path: Path,
    caplog,
) -> None:
    path = make_audio(tmp_path)
    monkeypatch.setattr(
        audio_validation,
        "probe_audio",
        lambda _: AudioProbeResult(
            codec="mp3",
            codec_type="audio",
            format_name="mp3",
            sample_rate=44_100,
            channels=1,
            duration_seconds=5.433469,
        ),
    )

    with caplog.at_level(logging.INFO, logger=audio_validation.__name__):
        result = audio_validation.validate_audio_input(path, settings())

    assert result.codec == "mp3"
    assert result.codec_type == "audio"
    assert result.format_name == "mp3"
    assert "codec=mp3 container=mp3" in caplog.text


def test_codec_and_container_aliases_are_normalized(monkeypatch, tmp_path: Path) -> None:
    path = make_audio(tmp_path)
    monkeypatch.setattr(
        audio_validation,
        "probe_audio",
        lambda _: AudioProbeResult(
            codec="mp3float",
            codec_type="AUDIO",
            format_name="mov,mp4,m4a,3gp,3g2,mj2",
            sample_rate=44_100,
            channels=1,
            duration_seconds=5.433469,
        ),
    )

    assert audio_validation.validate_audio_input(path, settings()).codec == "mp3float"


@pytest.mark.parametrize(
    ("codec", "container"),
    [
        ("pcm_s16le", "wav"),
        ("flac", "flac"),
        ("aac", "aac"),
        ("aac", "mov,mp4,m4a,3gp,3g2,mj2"),
        ("vorbis", "ogg"),
        ("opus", "ogg"),
        ("opus", "matroska,webm"),
    ],
)
def test_supported_platform_audio_formats(
    monkeypatch,
    tmp_path: Path,
    codec: str,
    container: str,
) -> None:
    path = make_audio(tmp_path)
    monkeypatch.setattr(
        audio_validation,
        "probe_audio",
        lambda _: AudioProbeResult(
            codec=codec,
            codec_type="audio",
            format_name=container,
            sample_rate=48_000,
            channels=2,
            duration_seconds=5.0,
        ),
    )

    assert audio_validation.validate_audio_input(path, settings()).codec == codec


def test_non_audio_stream_is_rejected(monkeypatch, tmp_path: Path) -> None:
    path = make_audio(tmp_path)
    monkeypatch.setattr(
        audio_validation,
        "probe_audio",
        lambda _: AudioProbeResult(
            codec="h264",
            codec_type="video",
            format_name="mp4",
            sample_rate=None,
            channels=None,
            duration_seconds=5.0,
        ),
    )

    with pytest.raises(AIJobError) as error:
        audio_validation.validate_audio_input(path, settings())

    assert error.value.code == "AUDIO_UNSUPPORTED"


def test_unsupported_audio_codec_is_rejected(monkeypatch, tmp_path: Path) -> None:
    path = make_audio(tmp_path)
    monkeypatch.setattr(
        audio_validation,
        "probe_audio",
        lambda _: AudioProbeResult(
            codec="cook",
            codec_type="audio",
            format_name="rm",
            sample_rate=44_100,
            channels=1,
            duration_seconds=5.0,
        ),
    )

    with pytest.raises(AIJobError) as error:
        audio_validation.validate_audio_input(path, settings())

    assert error.value.code == "AUDIO_UNSUPPORTED"
