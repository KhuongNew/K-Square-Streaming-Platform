from __future__ import annotations

import json
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord  # noqa: E402
from ai_lyric_system.alignment.whisper_result_adapter import WhisperWordTimeline  # noqa: E402
from ai_lyric_system.orchestration.ai_only_transcription import (  # noqa: E402
    AIOnlyTranscriptionRequest,
    AIOnlyTranscriptionService,
)


def timeline(
    words: list[tuple[str, float, float]],
    *,
    has_word_timestamps: bool = True,
    warnings: list[str] | None = None,
) -> WhisperWordTimeline:
    return WhisperWordTimeline(
        words=[
            NormalizedWhisperWord(
                index=index,
                word_original=word,
                word_normalized=word.casefold(),
                start=start,
                end=end,
                probability=0.9,
            )
            for index, (word, start, end) in enumerate(words)
        ],
        has_word_timestamps=has_word_timestamps,
        warnings=warnings or [],
    )


def timeline_with_confidence(
    words: list[tuple[str, float, float, float]],
    *,
    has_word_timestamps: bool = True,
) -> WhisperWordTimeline:
    return WhisperWordTimeline(
        words=[
            NormalizedWhisperWord(
                index=index,
                word_original=word,
                word_normalized=word.casefold(),
                start=start,
                end=end,
                probability=probability,
            )
            for index, (word, start, end, probability) in enumerate(words)
        ],
        has_word_timestamps=has_word_timestamps,
    )


def test_ai_only_word_timestamps_create_all_outputs() -> None:
    service = AIOnlyTranscriptionService()
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=timeline(
                [
                    ("Hello", 0.0, 0.2),
                    ("world.", 0.2, 0.5),
                    ("Sing", 1.4, 1.7),
                    ("again", 1.7, 2.0),
                ]
            ),
            requested_outputs=["srt", "vtt", "lrc", "json"],
            audio_duration=3.0,
        )
    )

    assert result.low_confidence is False
    assert set(result.outputs) == {"srt", "vtt", "lrc", "json"}
    assert "Hello world" in result.outputs["srt"]
    assert result.outputs["vtt"].startswith("WEBVTT")
    assert "[00:00.00]Hello world." in result.outputs["lrc"]
    json_lines = json.loads(result.outputs["json"])
    assert json_lines[0]["source"] == "whisper"
    assert json_lines[0]["match_method"] == "ai_only_word_timestamps"


def test_ai_only_groups_words_into_readable_cues() -> None:
    service = AIOnlyTranscriptionService(max_words=5, max_chars=50)
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=timeline(
                [
                    ("one", 0.0, 0.1),
                    ("two", 0.1, 0.2),
                    ("three", 0.2, 0.3),
                    ("four", 0.3, 0.4),
                    ("five", 0.4, 0.5),
                    ("six", 0.5, 0.6),
                ]
            ),
            requested_outputs=["json"],
        )
    )

    json_lines = json.loads(result.outputs["json"])
    assert len(json_lines) == 2
    assert json_lines[0]["text"] == "one two three four five"
    assert json_lines[1]["text"] == "six"


def test_ai_only_segment_only_timeline_is_low_confidence() -> None:
    service = AIOnlyTranscriptionService()
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=timeline(
                [("coarse", 0.0, 0.5), ("timing", 0.5, 1.0)],
                has_word_timestamps=False,
                warnings=["word timestamps were unavailable; used coarse segment-text fallback"],
            ),
            requested_outputs=["json"],
        )
    )

    assert result.low_confidence is True
    assert result.outputs["json"]
    assert "coarse segment timestamps" in " ".join(result.warnings)
    assert json.loads(result.outputs["json"])[0]["match_method"] == (
        "ai_only_coarse_segment_timestamps"
    )


def test_ai_only_empty_timeline_returns_warning_and_no_outputs() -> None:
    service = AIOnlyTranscriptionService()
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=WhisperWordTimeline(
                words=[],
                has_word_timestamps=True,
            ),
            requested_outputs=["srt"],
        )
    )

    assert result.low_confidence is True
    assert result.lines == []
    assert result.outputs == {}
    assert "did not produce usable subtitle lines" in " ".join(result.warnings)


def test_ai_only_invalid_words_are_ignored() -> None:
    service = AIOnlyTranscriptionService()
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=WhisperWordTimeline(
                words=[
                    NormalizedWhisperWord(
                        index=0,
                        word_original="",
                        word_normalized="",
                        start=0.0,
                        end=0.4,
                    ),
                    NormalizedWhisperWord(
                        index=1,
                        word_original="bad",
                        word_normalized="bad",
                        start=1.0,
                        end=1.0,
                    ),
                ],
                has_word_timestamps=True,
            ),
            requested_outputs=["json"],
        )
    )

    assert result.outputs == {}
    assert result.low_confidence is True


def test_ai_only_filters_trailing_hallucinated_outro_from_all_outputs() -> None:
    service = AIOnlyTranscriptionService()
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=timeline_with_confidence(
                [
                    ("real", 0.0, 0.3, 0.9),
                    ("lyric", 0.3, 0.7, 0.9),
                    ("line", 0.7, 1.0, 0.9),
                    ("Thanks", 40.0, 40.3, 0.0019),
                    ("for", 40.3, 40.5, 0.0019),
                    ("watching.", 40.5, 41.0, 0.0019),
                    ("Thank", 41.0, 41.3, 0.0019),
                    ("you", 41.3, 41.5, 0.0019),
                    ("very", 41.5, 41.8, 0.0019),
                    ("much.", 41.8, 42.0, 0.0019),
                ]
            ),
            requested_outputs=["srt", "vtt", "lrc", "json"],
        )
    )

    assert result.low_confidence is True
    assert set(result.outputs) == {"srt", "vtt", "lrc", "json"}
    for value in result.outputs.values():
        assert "Thanks for watching" not in value
        assert "Thank you very much" not in value
    assert "real lyric line" in result.outputs["srt"]
    assert "hallucination phrase" in " ".join(result.warnings)


def test_ai_only_all_filtered_returns_no_outputs() -> None:
    service = AIOnlyTranscriptionService()
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=timeline_with_confidence(
                [
                    ("Like", 0.0, 0.2, 0.8),
                    ("and", 0.2, 0.4, 0.8),
                    ("subscribe", 0.4, 0.8, 0.8),
                ]
            ),
            requested_outputs=["srt"],
        )
    )

    assert result.low_confidence is True
    assert result.outputs == {}
    assert result.lines == []
    assert "quality filtering removed all subtitle lines" in " ".join(result.warnings)


def test_ai_only_does_not_filter_low_confidence_normal_lyric() -> None:
    service = AIOnlyTranscriptionService()
    result = service.build_outputs(
        AIOnlyTranscriptionRequest(
            whisper_timeline=timeline_with_confidence(
                [
                    ("and", 0.0, 0.2, 0.01),
                    ("I", 0.2, 0.4, 0.01),
                    ("will", 0.4, 0.7, 0.01),
                    ("stay", 0.7, 1.0, 0.01),
                ]
            ),
            requested_outputs=["json"],
        )
    )

    assert result.outputs["json"]
    assert result.low_confidence is False
    assert "and I will stay" in result.outputs["json"]
