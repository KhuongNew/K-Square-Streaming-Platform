from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.whisper_result_adapter import WhisperResultAdapter  # noqa: E402


@dataclass
class WordObject:
    word: str
    start: float
    end: float
    probability: float | None = None


@dataclass
class SegmentObject:
    start: float
    end: float
    text: str
    words: list[WordObject] | None = None


def test_dict_segments_with_word_timestamps_convert_correctly() -> None:
    timeline = WhisperResultAdapter().to_timeline(
        [
            {
                "start": 0.0,
                "end": 1.0,
                "text": "Hello world",
                "words": [
                    {"word": "Hello,", "start": 0.1, "end": 0.4, "probability": 0.95},
                    {"word": "world!", "start": 0.5, "end": 0.9, "probability": 0.91},
                ],
            }
        ]
    )

    assert timeline.has_word_timestamps is True
    assert timeline.warnings == []
    assert timeline.word_count == 2
    assert [word.index for word in timeline.words] == [0, 1]
    assert [word.word_original for word in timeline.words] == ["Hello,", "world!"]
    assert [word.word_normalized for word in timeline.words] == ["hello", "world"]
    assert timeline.words[0].start == 0.1
    assert timeline.words[0].end == 0.4
    assert timeline.words[0].probability == 0.95
    assert timeline.start == 0.1
    assert timeline.end == 0.9


def test_object_segments_and_words_convert_correctly() -> None:
    timeline = WhisperResultAdapter().to_timeline(
        [
            SegmentObject(
                start=1.0,
                end=2.0,
                text="Sing again",
                words=[
                    WordObject("Sing", 1.0, 1.4, 0.8),
                    WordObject("again", 1.5, 2.0, 0.7),
                ],
            )
        ]
    )

    assert timeline.has_word_timestamps is True
    assert [word.word_normalized for word in timeline.words] == ["sing", "again"]
    assert timeline.words[1].probability == 0.7


def test_missing_word_timestamps_falls_back_to_segment_text_with_warning() -> None:
    timeline = WhisperResultAdapter().to_timeline(
        [{"text": "Hello world", "start": 2.0, "end": 4.0}]
    )

    assert timeline.has_word_timestamps is False
    assert timeline.warnings == [
        "word timestamps were unavailable; used coarse segment-text fallback"
    ]
    assert [word.word_original for word in timeline.words] == ["Hello", "world"]
    assert [word.word_normalized for word in timeline.words] == ["hello", "world"]
    assert timeline.words[0].start == 2.0
    assert timeline.words[-1].end == 4.0


def test_fallback_can_be_disabled() -> None:
    timeline = WhisperResultAdapter().to_timeline(
        [{"text": "Hello world", "start": 2.0, "end": 4.0}],
        fallback_to_segment_text=False,
    )

    assert timeline.has_word_timestamps is False
    assert timeline.words == []
    assert timeline.warnings == ["no usable word timestamps found"]


def test_hallucination_phrases_are_filtered() -> None:
    timeline = WhisperResultAdapter().to_timeline(
        [
            {
                "words": [
                    {"word": "thanks for watching", "start": 0.0, "end": 1.0},
                    {"word": "lyric", "start": 1.0, "end": 1.5},
                ]
            }
        ]
    )

    assert [word.word_normalized for word in timeline.words] == ["lyric"]


def test_unicode_word_original_is_preserved() -> None:
    timeline = WhisperResultAdapter().to_timeline(
        [
            {
                "words": [
                    {"word": "Đêm", "start": 0.0, "end": 0.4},
                    {"word": "폰서트", "start": 0.4, "end": 0.8},
                ]
            }
        ]
    )

    assert [word.word_original for word in timeline.words] == ["Đêm", "폰서트"]
    assert timeline.words[0].word_normalized
    assert timeline.words[1].word_normalized


def test_invalid_words_are_skipped() -> None:
    timeline = WhisperResultAdapter().to_timeline(
        [
            {
                "words": [
                    {"word": "", "start": 0.0, "end": 0.5},
                    {"word": "missing start", "end": 0.5},
                    {"word": "missing end", "start": 0.5},
                    {"word": "negative", "start": -1.0, "end": 0.5},
                    {"word": "zero", "start": 1.0, "end": 1.0},
                    {"word": "valid", "start": 1.1, "end": 1.5},
                ]
            }
        ]
    )

    assert [word.word_normalized for word in timeline.words] == ["valid"]
    assert "skipped word with missing text or timing" in timeline.warnings
    assert "skipped word with invalid timing" in timeline.warnings


def test_original_input_is_not_mutated() -> None:
    segments = [
        {
            "start": 0.0,
            "end": 1.0,
            "text": "Hello world",
            "words": [{"word": "Hello,", "start": 0.0, "end": 0.5}],
        }
    ]
    original = deepcopy(segments)

    WhisperResultAdapter().to_timeline(segments)

    assert segments == original
