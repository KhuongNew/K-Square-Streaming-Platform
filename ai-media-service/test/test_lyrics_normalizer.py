from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.alignment.lyrics_normalizer import LyricsNormalizer  # noqa: E402


def test_lyrics_normalizer_removes_section_tags_and_empty_lines() -> None:
    lines = LyricsNormalizer().normalize_lines("[Intro]\n\nHello world\n[Chorus]\nSing again")

    assert [line.original_text for line in lines] == ["Hello world", "Sing again"]
    assert [line.index for line in lines] == [1, 2]


def test_lyrics_normalizer_removes_noise_lines() -> None:
    lines = LyricsNormalizer().normalize_lines(
        ["12 Contributors", "You might also like", "Real lyric"]
    )

    assert [line.original_text for line in lines] == ["Real lyric"]


def test_lyrics_normalizer_preserves_original_and_creates_tokens() -> None:
    lines = LyricsNormalizer().normalize_lines("Hello, hello!!!")

    assert lines[0].original_text == "Hello, hello!!!"
    assert lines[0].normalized_text == "hello hello"
    assert lines[0].tokens == ["hello", "hello"]


def test_lyrics_normalizer_handles_vietnamese_unicode() -> None:
    lines = LyricsNormalizer().normalize_lines("Người im lặng gặp người hay nói")

    assert lines[0].normalized_text == "người im lặng gặp người hay nói"
    assert "người" in lines[0].tokens
