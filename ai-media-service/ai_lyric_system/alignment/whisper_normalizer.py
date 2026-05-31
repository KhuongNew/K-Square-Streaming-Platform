from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ai_lyric_system.alignment.lyrics_normalizer import normalize_for_match


HALLUCINATION_PHRASES = (
    "accurate song lyrics without repetition",
    "thanks for watching",
    "subtitles by",
)


@dataclass(frozen=True)
class NormalizedWhisperWord:
    index: int
    word_original: str
    word_normalized: str
    start: float
    end: float
    probability: float | None = None


class WhisperNormalizer:
    def normalize_segments(self, segments: list[dict[str, Any]]) -> list[NormalizedWhisperWord]:
        words: list[NormalizedWhisperWord] = []
        for segment in segments:
            segment_words = segment.get("words") or []
            if segment_words:
                for word in segment_words:
                    self._append_word(words, word)
                continue

            text = str(segment.get("text") or "")
            normalized_text = normalize_for_match(text)
            if self._is_hallucination(normalized_text):
                continue
            tokens = normalized_text.split()
            if not tokens:
                continue
            start = float(segment.get("start") or 0.0)
            end = float(segment.get("end") or start)
            duration = max(0.0, end - start)
            step = duration / len(tokens) if tokens else 0.0
            for offset, token in enumerate(tokens):
                token_start = start + step * offset
                token_end = end if offset == len(tokens) - 1 else token_start + step
                words.append(
                    NormalizedWhisperWord(
                        index=len(words),
                        word_original=token,
                        word_normalized=token,
                        start=token_start,
                        end=token_end,
                        probability=None,
                    )
                )
        return words

    def _append_word(self, words: list[NormalizedWhisperWord], word: dict[str, Any]) -> None:
        original = str(word.get("word") or "").strip()
        normalized = normalize_for_match(original)
        if not normalized or self._is_hallucination(normalized):
            return

        words.append(
            NormalizedWhisperWord(
                index=len(words),
                word_original=original,
                word_normalized=normalized,
                start=float(word.get("start") or 0.0),
                end=float(word.get("end") or word.get("start") or 0.0),
                probability=(
                    float(word["probability"])
                    if word.get("probability") is not None
                    else None
                ),
            )
        )

    def _is_hallucination(self, normalized_text: str) -> bool:
        return any(phrase in normalized_text for phrase in HALLUCINATION_PHRASES)
