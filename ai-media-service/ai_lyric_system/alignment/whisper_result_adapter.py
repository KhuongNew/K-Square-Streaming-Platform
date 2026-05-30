from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterable

from ai_lyric_system.alignment.lyrics_normalizer import normalize_for_match
from ai_lyric_system.alignment.whisper_normalizer import (
    NormalizedWhisperWord,
    WhisperNormalizer,
)


@dataclass(frozen=True)
class WhisperWordTimeline:
    words: list[NormalizedWhisperWord]
    has_word_timestamps: bool
    warnings: list[str] = field(default_factory=list)

    @property
    def word_count(self) -> int:
        return len(self.words)

    @property
    def start(self) -> float | None:
        if not self.words:
            return None
        return self.words[0].start

    @property
    def end(self) -> float | None:
        if not self.words:
            return None
        return self.words[-1].end


class WhisperResultAdapter:
    def __init__(self, normalizer: WhisperNormalizer | None = None) -> None:
        self.normalizer = normalizer or WhisperNormalizer()

    def to_timeline(
        self,
        segments: Iterable[Any],
        *,
        fallback_to_segment_text: bool = True,
    ) -> WhisperWordTimeline:
        warnings: list[str] = []
        words: list[NormalizedWhisperWord] = []
        saw_word_timestamps = False

        for segment in segments:
            segment_words = _get_value(segment, "words")
            if segment_words:
                saw_word_timestamps = True
                for raw_word in segment_words:
                    self._append_word(words, raw_word, warnings)
                continue

            if fallback_to_segment_text:
                self._append_segment_text(words, segment, warnings)

        if saw_word_timestamps:
            has_word_timestamps = True
        else:
            has_word_timestamps = False
            if fallback_to_segment_text and words:
                warnings.append(
                    "word timestamps were unavailable; used coarse segment-text fallback"
                )
            elif not words:
                warnings.append("no usable word timestamps found")

        return WhisperWordTimeline(
            words=_reindex(words),
            has_word_timestamps=has_word_timestamps,
            warnings=warnings,
        )

    def _append_word(
        self,
        words: list[NormalizedWhisperWord],
        raw_word: Any,
        warnings: list[str],
    ) -> None:
        original = _get_text(raw_word, "word")
        start = _get_float(raw_word, "start")
        end = _get_float(raw_word, "end")
        probability = _get_float(raw_word, "probability")
        if original is None or start is None or end is None:
            warnings.append("skipped word with missing text or timing")
            return
        if start < 0 or end <= start:
            warnings.append("skipped word with invalid timing")
            return

        normalized = normalize_for_match(original)
        if not normalized or self.normalizer._is_hallucination(normalized):
            return

        words.append(
            NormalizedWhisperWord(
                index=len(words),
                word_original=original,
                word_normalized=normalized,
                start=start,
                end=end,
                probability=probability,
            )
        )

    def _append_segment_text(
        self,
        words: list[NormalizedWhisperWord],
        segment: Any,
        warnings: list[str],
    ) -> None:
        text = _get_text(segment, "text")
        start = _get_float(segment, "start")
        end = _get_float(segment, "end")
        if text is None or start is None or end is None:
            return
        if start < 0 or end <= start:
            warnings.append("skipped segment text fallback with invalid timing")
            return

        normalized_segment = normalize_for_match(text)
        if not normalized_segment or self.normalizer._is_hallucination(normalized_segment):
            return

        token_pairs: list[tuple[str, str]] = []
        for original_token in text.split():
            normalized_token = normalize_for_match(original_token)
            if not normalized_token or self.normalizer._is_hallucination(normalized_token):
                continue
            token_pairs.append((original_token.strip(), normalized_token))

        if not token_pairs:
            return

        duration = end - start
        step = duration / len(token_pairs)
        for offset, (original_token, normalized_token) in enumerate(token_pairs):
            token_start = start + step * offset
            token_end = end if offset == len(token_pairs) - 1 else token_start + step
            words.append(
                NormalizedWhisperWord(
                    index=len(words),
                    word_original=original_token,
                    word_normalized=normalized_token,
                    start=token_start,
                    end=token_end,
                    probability=None,
                )
            )


def _reindex(words: list[NormalizedWhisperWord]) -> list[NormalizedWhisperWord]:
    return [
        NormalizedWhisperWord(
            index=index,
            word_original=word.word_original,
            word_normalized=word.word_normalized,
            start=word.start,
            end=word.end,
            probability=word.probability,
        )
        for index, word in enumerate(words)
    ]


def _get_value(item: Any, key: str) -> Any:
    if isinstance(item, dict):
        return item.get(key)
    return getattr(item, key, None)


def _get_text(item: Any, key: str) -> str | None:
    value = _get_value(item, key)
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _get_float(item: Any, key: str) -> float | None:
    value = _get_value(item, key)
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
