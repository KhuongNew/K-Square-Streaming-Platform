from __future__ import annotations

from copy import deepcopy
import sys
from pathlib import Path

import pytest


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.orchestration.lyrics_runtime_services import (  # noqa: E402
    TimelineProviderContext,
    UnavailableWhisperTimelineProvider,
)
from ai_lyric_system.orchestration.whisper_runtime_factory import (  # noqa: E402
    build_whisper_timeline_provider,
)
from ai_lyric_system.orchestration.whisper_timeline_provider import (  # noqa: E402
    EngineWhisperTimelineProvider,
)


def make_audio(tmp_path: Path) -> Path:
    audio_path = tmp_path / "song.mp3"
    audio_path.write_bytes(b"fake audio")
    return audio_path


def test_provider_requires_transcribe_func() -> None:
    with pytest.raises(ValueError, match="transcribe_func is required"):
        EngineWhisperTimelineProvider(None)  # type: ignore[arg-type]


def test_factory_without_transcribe_func_returns_unavailable_provider() -> None:
    provider = build_whisper_timeline_provider()

    assert isinstance(provider, UnavailableWhisperTimelineProvider)


def test_factory_with_transcribe_func_returns_engine_provider(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_engine(path: Path, context: TimelineProviderContext):
        return [{"words": [{"word": "Factory", "start": 0.0, "end": 0.5}]}]

    provider = build_whisper_timeline_provider(fake_engine)
    timeline = provider.get_timeline(
        audio_path,
        task_id="task-1",
        context=TimelineProviderContext(),
    )

    assert isinstance(provider, EngineWhisperTimelineProvider)
    assert timeline is not None
    assert [word.word_normalized for word in timeline.words] == ["factory"]


def test_fake_engine_word_timestamps_return_timeline(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_engine(path: Path, context: TimelineProviderContext):
        assert path == audio_path
        assert context.profile == "quality"
        return [
            {
                "words": [
                    {"word": "Hello", "start": 0.0, "end": 0.4, "probability": 0.9},
                    {"word": "world", "start": 0.4, "end": 0.8, "probability": 0.8},
                ]
            }
        ]

    context = TimelineProviderContext(profile="quality")
    timeline = EngineWhisperTimelineProvider(fake_engine).get_timeline(
        audio_path,
        task_id="task-1",
        context=context,
    )

    assert timeline is not None
    assert timeline.has_word_timestamps is True
    assert [word.word_normalized for word in timeline.words] == ["hello", "world"]
    assert context.warnings == []


def test_fake_engine_segment_only_output_returns_warning(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_engine(path: Path, context: TimelineProviderContext):
        return [{"text": "Hello world", "start": 1.0, "end": 3.0}]

    context = TimelineProviderContext()
    timeline = EngineWhisperTimelineProvider(fake_engine).get_timeline(
        audio_path,
        task_id="task-1",
        context=context,
    )

    assert timeline is not None
    assert timeline.has_word_timestamps is False
    assert [word.word_original for word in timeline.words] == ["Hello", "world"]
    assert "word timestamps were unavailable; used coarse segment-text fallback" in context.warnings


def test_engine_exception_returns_none_with_warning(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_engine(path: Path, context: TimelineProviderContext):
        raise RuntimeError("engine down")

    context = TimelineProviderContext()
    timeline = EngineWhisperTimelineProvider(fake_engine).get_timeline(
        audio_path,
        task_id="task-1",
        context=context,
    )

    assert timeline is None
    assert context.warnings == ["Whisper timeline engine failed: engine down"]


def test_invalid_audio_path_returns_none_with_warning(tmp_path: Path) -> None:
    missing_path = tmp_path / "missing.mp3"
    calls = []

    def fake_engine(path: Path, context: TimelineProviderContext):
        calls.append(path)
        return []

    context = TimelineProviderContext()
    timeline = EngineWhisperTimelineProvider(fake_engine).get_timeline(
        missing_path,
        task_id="task-1",
        context=context,
    )

    assert timeline is None
    assert calls == []
    assert context.warnings == ["audio_path does not exist or is not a file"]


def test_provider_accepts_tuple_result_shape(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_engine(path: Path, context: TimelineProviderContext):
        return (
            [{"words": [{"word": "Sing", "start": 0.0, "end": 0.5}]}],
            {"language": "en"},
        )

    timeline = EngineWhisperTimelineProvider(fake_engine).get_timeline(
        audio_path,
        task_id="task-1",
        context=TimelineProviderContext(),
    )

    assert timeline is not None
    assert [word.word_normalized for word in timeline.words] == ["sing"]


def test_provider_accepts_dict_result_shape(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_engine(path: Path, context: TimelineProviderContext):
        return {
            "segments": [
                {"words": [{"word": "Again", "start": 1.0, "end": 1.5}]}
            ]
        }

    timeline = EngineWhisperTimelineProvider(fake_engine).get_timeline(
        audio_path,
        task_id="task-1",
        context=TimelineProviderContext(),
    )

    assert timeline is not None
    assert [word.word_normalized for word in timeline.words] == ["again"]


def test_provider_does_not_mutate_engine_output(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)
    engine_output = [
        {
            "text": "Hello world",
            "start": 0.0,
            "end": 1.0,
            "words": [{"word": "Hello", "start": 0.0, "end": 0.5}],
        }
    ]
    original = deepcopy(engine_output)

    def fake_engine(path: Path, context: TimelineProviderContext):
        return engine_output

    EngineWhisperTimelineProvider(fake_engine).get_timeline(
        audio_path,
        task_id="task-1",
        context=TimelineProviderContext(),
    )

    assert engine_output == original


def test_no_usable_segments_returns_none_with_warning(tmp_path: Path) -> None:
    audio_path = make_audio(tmp_path)

    def fake_engine(path: Path, context: TimelineProviderContext):
        return {"segments": None}

    context = TimelineProviderContext()
    timeline = EngineWhisperTimelineProvider(fake_engine).get_timeline(
        audio_path,
        task_id="task-1",
        context=context,
    )

    assert timeline is None
    assert context.warnings == ["Whisper timeline engine returned no usable segments"]
