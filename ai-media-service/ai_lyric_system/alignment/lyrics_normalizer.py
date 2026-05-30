from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


SECTION_TAG_PATTERN = re.compile(
    r"^\s*\[(?:intro|verse|chorus|bridge|outro|instrumental|hook|pre-chorus|refrain|đoạn|điệp khúc)[^\]]*\]\s*$",
    re.IGNORECASE,
)
NOISE_PATTERNS = (
    "contributors",
    "embed",
    "you might also like",
    "translations",
    "romanized",
)


@dataclass(frozen=True)
class NormalizedLyricLine:
    index: int
    original_text: str
    normalized_text: str
    tokens: list[str]


class LyricsNormalizer:
    def normalize_lines(self, raw_lyrics: str | list[str]) -> list[NormalizedLyricLine]:
        raw_lines = raw_lyrics.splitlines() if isinstance(raw_lyrics, str) else raw_lyrics
        result: list[NormalizedLyricLine] = []

        for raw_line in raw_lines:
            original = " ".join(str(raw_line).strip().split())
            if not original or SECTION_TAG_PATTERN.match(original):
                continue

            normalized = normalize_for_match(original)
            if not normalized or self._is_noise_line(normalized):
                continue

            result.append(
                NormalizedLyricLine(
                    index=len(result) + 1,
                    original_text=original,
                    normalized_text=normalized,
                    tokens=normalized.split(),
                )
            )
        return result

    def _is_noise_line(self, normalized_text: str) -> bool:
        return any(pattern in normalized_text for pattern in NOISE_PATTERNS)


def normalize_for_match(text: str | None) -> str:
    if not text:
        return ""
    value = unicodedata.normalize("NFKC", text).casefold()
    value = "".join(char if char.isalnum() else " " for char in value)
    return " ".join(value.split())
