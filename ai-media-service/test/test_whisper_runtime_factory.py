from __future__ import annotations

import builtins
import sys
from types import SimpleNamespace
from pathlib import Path

import pytest


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.orchestration.lyrics_runtime_services import (  # noqa: E402
    TimelineProviderContext,
    UnavailableWhisperTimelineProvider,
)
from ai_lyric_system.ai_worker.errors import AIJobError  # noqa: E402
from ai_lyric_system.orchestration.whisper_runtime_factory import (  # noqa: E402
    ConfiguredUnavailableWhisperTimelineProvider,
    WhisperRuntimeConfig,
    build_faster_whisper_transcribe_func,
    build_whisper_runtime_config_from_settings,
    build_whisper_timeline_provider,
)
from ai_lyric_system.orchestration.whisper_timeline_provider import (  # noqa: E402
    EngineWhisperTimelineProvider,
)


def make_audio(tmp_path: Path) -> Path:
    audio_path = tmp_path / "song.mp3"
    audio_path.write_bytes(b"fake audio")
    return audio_path


def test_default_config_returns_unavailable_provider() -> None:
    provider = build_whisper_timeline_provider()

    assert isinstance(provider, UnavailableWhisperTimelineProvider)


def test_disabled_config_returns_unavailable_provider() -> None:
    provider = build_whisper_timeline_provider(WhisperRuntimeConfig(enabled=False))

    assert isinstance(provider, UnavailableWhisperTimelineProvider)


def test_settings_derived_disabled_config_keeps_provider_unavailable(monkeypatch) -> None:
    monkeypatch.delenv("ENABLE_REAL_WHISPER", raising=False)

    config = build_whisper_runtime_config_from_settings()
    provider = build_whisper_timeline_provider(config)

    assert config.enabled is False
    assert isinstance(provider, UnavailableWhisperTimelineProvider)


def test_settings_derived_enabled_config_does_not_load_model_without_builder(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ENABLE_REAL_WHISPER", "true")
    monkeypatch.setenv("WHISPER_MODEL", "small")
    monkeypatch.setenv("WHISPER_DEVICE", "cpu")
    monkeypatch.setenv("WHISPER_COMPUTE_TYPE", "int8")
    monkeypatch.setenv("WHISPER_PROFILE", "lyrics_context")
    audio_path = make_audio(tmp_path)

    config = build_whisper_runtime_config_from_settings()
    provider = build_whisper_timeline_provider(config)
    context = TimelineProviderContext()
    timeline = provider.get_timeline(audio_path, task_id="task-1", context=context)

    assert config == WhisperRuntimeConfig(
        enabled=True,
        model="small",
        device="cpu",
        compute_type="int8",
        profile="lyrics_context",
    )
    assert isinstance(provider, ConfiguredUnavailableWhisperTimelineProvider)
    assert timeline is None
    assert context.warnings == [
        "Whisper runtime is enabled but no engine builder is configured"
    ]


def test_transcribe_func_takes_precedence_over_config(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_transcribe(path: Path, context: TimelineProviderContext):
        return [{"words": [{"word": "hello", "start": 0.0, "end": 0.5}]}]

    provider = build_whisper_timeline_provider(
        WhisperRuntimeConfig(enabled=True),
        transcribe_func=fake_transcribe,
    )
    timeline = provider.get_timeline(
        audio_path,
        task_id="task-1",
        context=TimelineProviderContext(),
    )

    assert isinstance(provider, EngineWhisperTimelineProvider)
    assert timeline is not None
    assert [word.word_normalized for word in timeline.words] == ["hello"]


def test_enabled_config_with_fake_builder_returns_engine_provider(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    seen_configs: list[WhisperRuntimeConfig] = []

    def fake_builder(config: WhisperRuntimeConfig):
        seen_configs.append(config)

        def fake_transcribe(path: Path, context: TimelineProviderContext):
            return [{"words": [{"word": "factory", "start": 0.0, "end": 0.5}]}]

        return fake_transcribe

    config = WhisperRuntimeConfig(enabled=True, profile="lyrics_vad_off")
    provider = build_whisper_timeline_provider(config, engine_builder=fake_builder)
    timeline = provider.get_timeline(
        audio_path,
        task_id="task-1",
        context=TimelineProviderContext(),
    )

    assert isinstance(provider, EngineWhisperTimelineProvider)
    assert seen_configs == [config]
    assert timeline is not None
    assert [word.word_normalized for word in timeline.words] == ["factory"]


def test_enabled_config_without_builder_returns_controlled_unavailable_provider(
    tmp_path: Path,
) -> None:
    audio_path = make_audio(tmp_path)
    provider = build_whisper_timeline_provider(WhisperRuntimeConfig(enabled=True))
    context = TimelineProviderContext()

    timeline = provider.get_timeline(audio_path, task_id="task-1", context=context)

    assert isinstance(provider, ConfiguredUnavailableWhisperTimelineProvider)
    assert timeline is None
    assert context.warnings == [
        "Whisper runtime is enabled but no engine builder is configured"
    ]


def test_builder_error_is_deferred_until_first_transcription(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def failing_builder(config: WhisperRuntimeConfig):
        raise RuntimeError("model unavailable")

    provider = build_whisper_timeline_provider(
        WhisperRuntimeConfig(enabled=True),
        engine_builder=failing_builder,
    )
    context = TimelineProviderContext()

    with pytest.raises(RuntimeError, match="model unavailable"):
        provider.get_timeline(audio_path, task_id="task-1", context=context)

    assert isinstance(provider, EngineWhisperTimelineProvider)


def test_factory_import_and_default_build_do_not_import_faster_whisper(monkeypatch) -> None:
    real_import = builtins.__import__
    imports: list[str] = []

    def tracking_import(name, globals=None, locals=None, fromlist=(), level=0):
        imports.append(name)
        if name == "faster_whisper":
            raise AssertionError("faster_whisper should not be imported")
        return real_import(name, globals, locals, fromlist, level)

    monkeypatch.setattr(builtins, "__import__", tracking_import)

    provider = build_whisper_timeline_provider()

    assert isinstance(provider, UnavailableWhisperTimelineProvider)
    assert "faster_whisper" not in imports


def test_real_builder_import_is_lazy_and_controlled(monkeypatch) -> None:
    real_import = builtins.__import__

    def fake_import(name, globals=None, locals=None, fromlist=(), level=0):
        if name == "faster_whisper":
            raise ImportError("not installed")
        return real_import(name, globals, locals, fromlist, level)

    monkeypatch.setattr(builtins, "__import__", fake_import)

    try:
        build_faster_whisper_transcribe_func(WhisperRuntimeConfig(enabled=True))
    except AIJobError as exc:
        assert exc.code == "MODEL_LOAD_FAILED"
        assert "Faster-Whisper runtime is not available" in str(exc)
    else:
        raise AssertionError("expected controlled RuntimeError")


def test_unknown_profile_fails_before_faster_whisper_import(monkeypatch) -> None:
    real_import = builtins.__import__
    imports: list[str] = []

    def tracking_import(name, globals=None, locals=None, fromlist=(), level=0):
        imports.append(name)
        return real_import(name, globals, locals, fromlist, level)

    monkeypatch.setattr(builtins, "__import__", tracking_import)

    try:
        build_faster_whisper_transcribe_func(
            WhisperRuntimeConfig(enabled=True, profile="unknown")
        )
    except ValueError as exc:
        assert "Unknown Whisper profile" in str(exc)
    else:
        raise AssertionError("expected controlled ValueError")

    assert "faster_whisper" not in imports


def test_cuda_request_fails_before_model_load_when_pytorch_cuda_is_unavailable(
    monkeypatch,
) -> None:
    monkeypatch.setitem(
        sys.modules,
        "torch",
        SimpleNamespace(cuda=SimpleNamespace(is_available=lambda: False)),
    )

    with pytest.raises(AIJobError) as error:
        build_faster_whisper_transcribe_func(
            WhisperRuntimeConfig(enabled=True, device="cuda")
        )

    assert error.value.code == "CUDA_UNAVAILABLE"
