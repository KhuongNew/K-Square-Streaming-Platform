from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.whisper_normalizer import WhisperNormalizer  # noqa: E402


def test_whisper_normalizer_converts_word_dicts() -> None:
    words = WhisperNormalizer().normalize_segments(
        [
            {
                "words": [
                    {"word": "Hello,", "start": 0.0, "end": 0.4, "probability": 0.9},
                    {"word": "world!", "start": 0.4, "end": 0.8, "probability": 0.8},
                ]
            }
        ]
    )

    assert [word.word_normalized for word in words] == ["hello", "world"]
    assert words[0].word_original == "Hello,"
    assert words[0].start == 0.0
    assert words[0].end == 0.4
    assert words[0].probability == 0.9


def test_whisper_normalizer_filters_known_hallucinations() -> None:
    words = WhisperNormalizer().normalize_segments(
        [
            {
                "words": [
                    {"word": "thanks for watching", "start": 0.0, "end": 1.0},
                    {"word": "lyric", "start": 1.0, "end": 1.5},
                ]
            }
        ]
    )

    assert [word.word_normalized for word in words] == ["lyric"]


def test_whisper_normalizer_falls_back_to_segment_text() -> None:
    words = WhisperNormalizer().normalize_segments(
        [{"text": "Hello world", "start": 2.0, "end": 4.0}]
    )

    assert [word.word_normalized for word in words] == ["hello", "world"]
    assert words[0].start == 2.0
    assert words[-1].end == 4.0
