from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.config.settings import load_settings  # noqa: E402
from ai_lyric_system.core.paths import get_output_dir  # noqa: E402


SETTING_ENV_VARS = [
    "ENABLE_REAL_WHISPER",
    "WHISPER_MODEL",
    "WHISPER_DEVICE",
    "WHISPER_COMPUTE_TYPE",
    "WHISPER_PROFILE",
    "ENABLE_DEMUCS",
    "DEMUCS_MODEL",
    "DEMUCS_DEVICE",
    "OUTPUT_DIR",
    "AI_MEDIA_OUTPUT_DIR",
    "AI_MEDIA_DATABASE_PATH",
    "LYRICS_DB_PATH",
    "ENABLE_LYRICS_ASYNC",
    "AI_MOCK_PROCESSING_ENABLED",
]


def clear_setting_env(monkeypatch) -> None:
    for name in SETTING_ENV_VARS:
        monkeypatch.delenv(name, raising=False)


def test_default_settings_are_safe(monkeypatch) -> None:
    clear_setting_env(monkeypatch)

    settings = load_settings()

    assert settings.enable_real_whisper is False
    assert settings.whisper_model == "medium"
    assert settings.whisper_device == "auto"
    assert settings.whisper_compute_type is None
    assert settings.whisper_profile == "lyrics_vad_off"
    assert settings.enable_demucs is False
    assert settings.demucs_model == "htdemucs"
    assert settings.demucs_device == "auto"
    assert settings.output_dir == get_output_dir()
    assert settings.lyrics_db_path == settings.database_path
    assert settings.enable_lyrics_async is False
    assert settings.mock_processing_enabled is False


def test_env_overrides_parse_correctly(monkeypatch, tmp_path: Path) -> None:
    clear_setting_env(monkeypatch)
    output_dir = tmp_path / "custom_outputs"
    db_path = tmp_path / "lyrics_jobs.db"
    monkeypatch.setenv("ENABLE_REAL_WHISPER", "yes")
    monkeypatch.setenv("WHISPER_MODEL", "small")
    monkeypatch.setenv("WHISPER_DEVICE", "cpu")
    monkeypatch.setenv("WHISPER_COMPUTE_TYPE", "int8")
    monkeypatch.setenv("WHISPER_PROFILE", "lyrics_context")
    monkeypatch.setenv("ENABLE_DEMUCS", "true")
    monkeypatch.setenv("DEMUCS_MODEL", "htdemucs_ft")
    monkeypatch.setenv("DEMUCS_DEVICE", "cuda")
    monkeypatch.setenv("OUTPUT_DIR", str(output_dir))
    monkeypatch.setenv("LYRICS_DB_PATH", str(db_path))
    monkeypatch.setenv("ENABLE_LYRICS_ASYNC", "on")

    settings = load_settings()

    assert settings.enable_real_whisper is True
    assert settings.whisper_model == "small"
    assert settings.whisper_device == "cpu"
    assert settings.whisper_compute_type == "int8"
    assert settings.whisper_profile == "lyrics_context"
    assert settings.enable_demucs is True
    assert settings.demucs_model == "htdemucs_ft"
    assert settings.demucs_device == "cuda"
    assert settings.output_dir == output_dir.resolve()
    assert settings.lyrics_db_path == db_path.resolve()
    assert settings.enable_lyrics_async is True


def test_ai_media_output_dir_takes_precedence_over_output_dir(monkeypatch, tmp_path: Path) -> None:
    clear_setting_env(monkeypatch)
    monkeypatch.setenv("OUTPUT_DIR", str(tmp_path / "generic_outputs"))
    monkeypatch.setenv("AI_MEDIA_OUTPUT_DIR", str(tmp_path / "ai_media_outputs"))

    settings = load_settings()

    assert settings.output_dir == (tmp_path / "ai_media_outputs").resolve()
