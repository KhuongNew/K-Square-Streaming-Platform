from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.database.hasher import generate_audio_sha256  # noqa: E402
from ai_lyric_system.orchestration.demucs_runtime import (  # noqa: E402
    DemucsRuntimeConfig,
    ManualDemucsService,
    build_demucs_runtime_config_from_settings,
)


def make_audio(tmp_path: Path, content: bytes = b"fake audio") -> Path:
    audio_path = tmp_path / "song.mp3"
    audio_path.write_bytes(content)
    return audio_path


def test_demucs_settings_defaults_are_safe(monkeypatch) -> None:
    monkeypatch.delenv("ENABLE_DEMUCS", raising=False)
    monkeypatch.delenv("DEMUCS_MODEL", raising=False)
    monkeypatch.delenv("DEMUCS_DEVICE", raising=False)

    config = build_demucs_runtime_config_from_settings()

    assert config == DemucsRuntimeConfig(
        model="htdemucs",
        device="auto",
        force=False,
        keep_extra_stems=False,
    )


def test_demucs_settings_overrides_do_not_run_demucs(monkeypatch) -> None:
    monkeypatch.setenv("ENABLE_DEMUCS", "true")
    monkeypatch.setenv("DEMUCS_MODEL", "htdemucs_ft")
    monkeypatch.setenv("DEMUCS_DEVICE", "cuda")

    config = build_demucs_runtime_config_from_settings(force=True, keep_extra_stems=True)

    assert config == DemucsRuntimeConfig(
        model="htdemucs_ft",
        device="cuda",
        force=True,
        keep_extra_stems=True,
    )


def test_fake_runner_creates_vocals_and_service_returns_normalized_path(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    calls = []

    def fake_runner(path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        calls.append((path, output_dir, config))
        vocals = output_dir / "vocals.wav"
        vocals.write_bytes(b"vocals")
        return vocals

    service = ManualDemucsService(base_output_dir=tmp_path / "outputs" / "demucs", runner=fake_runner)
    result = service.separate(audio_path)

    audio_hash = generate_audio_sha256(audio_path)
    expected_path = tmp_path / "outputs" / "demucs" / audio_hash / "vocals.wav"
    assert result.error is None
    assert result.vocals_path == expected_path.resolve()
    assert expected_path.is_file()
    assert len(calls) == 1


def test_existing_vocals_reused_when_force_false(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    audio_hash = generate_audio_sha256(audio_path)
    vocals_path = tmp_path / "outputs" / "demucs" / audio_hash / "vocals.wav"
    vocals_path.parent.mkdir(parents=True)
    vocals_path.write_bytes(b"existing")
    calls = []

    def fake_runner(path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        calls.append(path)
        return vocals_path

    result = ManualDemucsService(
        base_output_dir=tmp_path / "outputs" / "demucs",
        runner=fake_runner,
    ).separate(audio_path, config=DemucsRuntimeConfig(force=False))

    assert result.error is None
    assert result.reused_existing is True
    assert result.vocals_path == vocals_path.resolve()
    assert calls == []


def test_force_true_calls_runner_again(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    audio_hash = generate_audio_sha256(audio_path)
    vocals_path = tmp_path / "outputs" / "demucs" / audio_hash / "vocals.wav"
    vocals_path.parent.mkdir(parents=True)
    vocals_path.write_bytes(b"old")
    calls = []

    def fake_runner(path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        calls.append(path)
        vocals_path.write_bytes(b"new")
        return vocals_path

    result = ManualDemucsService(
        base_output_dir=tmp_path / "outputs" / "demucs",
        runner=fake_runner,
    ).separate(audio_path, config=DemucsRuntimeConfig(force=True))

    assert result.error is None
    assert result.reused_existing is False
    assert calls == [audio_path.resolve()]
    assert vocals_path.read_bytes() == b"new"


def test_no_runner_returns_controlled_error(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    result = ManualDemucsService(base_output_dir=tmp_path / "outputs" / "demucs").separate(audio_path)

    assert result.vocals_path is None
    assert result.error == "Demucs runner is not configured"


def test_runner_failure_returns_controlled_error(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def failing_runner(path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        raise RuntimeError("demucs failed")

    result = ManualDemucsService(
        base_output_dir=tmp_path / "outputs" / "demucs",
        runner=failing_runner,
    ).separate(audio_path)

    assert result.vocals_path is None
    assert result.error == "Demucs separation failed: demucs failed"


def test_returned_path_outside_output_base_is_rejected(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    outside = tmp_path / "outside" / "vocals.wav"
    outside.parent.mkdir()
    outside.write_bytes(b"bad")

    def unsafe_runner(path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        return outside

    result = ManualDemucsService(
        base_output_dir=tmp_path / "outputs" / "demucs",
        runner=unsafe_runner,
    ).separate(audio_path)

    assert result.vocals_path is None
    assert result.error is not None
    assert "Demucs separation failed" in result.error


def test_nested_runner_output_is_copied_to_normalized_vocals_path(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def nested_runner(path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        nested = output_dir / config.model / path.stem / "vocals.wav"
        nested.parent.mkdir(parents=True)
        nested.write_bytes(b"nested vocals")
        return nested

    result = ManualDemucsService(
        base_output_dir=tmp_path / "outputs" / "demucs",
        runner=nested_runner,
    ).separate(audio_path)

    assert result.error is None
    assert result.vocals_path is not None
    assert result.vocals_path.name == "vocals.wav"
    assert result.vocals_path.parent.name == generate_audio_sha256(audio_path)
    assert result.vocals_path.read_bytes() == b"nested vocals"


def test_missing_audio_returns_controlled_error(tmp_path: Path) -> None:
    missing_audio = tmp_path / "missing.mp3"
    calls = []

    def fake_runner(path: Path, output_dir: Path, config: DemucsRuntimeConfig) -> Path:
        calls.append(path)
        return output_dir / "vocals.wav"

    result = ManualDemucsService(
        base_output_dir=tmp_path / "outputs" / "demucs",
        runner=fake_runner,
    ).separate(missing_audio)

    assert result.error == "input audio path does not exist or is not a file"
    assert result.vocals_path is None
    assert calls == []
