from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher

from ai_lyric_system.alignment.lyrics_normalizer import NormalizedLyricLine
from ai_lyric_system.alignment.whisper_normalizer import NormalizedWhisperWord
from ai_lyric_system.subtitles.models import SubtitleLine


LOW_CONFIDENCE_THRESHOLD = 0.55
MIN_LINE_MATCH_RATIO = 0.58
WINDOW_PADDING_WORDS = 4
DEFAULT_INTERPOLATED_DURATION = 1.5


@dataclass(frozen=True)
class AlignmentMetrics:
    matched_word_ratio: float
    matched_line_ratio: float
    unmatched_line_count: int
    interpolated_line_count: int
    average_chars_per_second: float
    overlap_count: int
    alignment_score: float
    low_confidence: bool


@dataclass(frozen=True)
class AlignmentResult:
    lines: list[SubtitleLine]
    metrics: AlignmentMetrics


@dataclass(frozen=True)
class _LineMatch:
    lyric_line: NormalizedLyricLine
    word_start_index: int | None
    word_end_index: int | None
    ratio: float
    interpolated: bool = False

    @property
    def matched(self) -> bool:
        return self.word_start_index is not None and self.word_end_index is not None


class LyricsAligner:
    def align(
        self,
        lyric_lines: list[NormalizedLyricLine],
        whisper_words: list[NormalizedWhisperWord],
        *,
        audio_duration: float | None = None,
    ) -> AlignmentResult:
        if not lyric_lines:
            return AlignmentResult(lines=[], metrics=self._build_metrics([], [], whisper_words))

        matches = self._match_lines(lyric_lines, whisper_words)
        aligned_lines = self._build_lines(matches, whisper_words, audio_duration=audio_duration)
        metrics = self._build_metrics(aligned_lines, matches, whisper_words)
        return AlignmentResult(lines=aligned_lines, metrics=metrics)

    def _match_lines(
        self,
        lyric_lines: list[NormalizedLyricLine],
        whisper_words: list[NormalizedWhisperWord],
    ) -> list[_LineMatch]:
        result: list[_LineMatch] = []
        search_from = 0

        for lyric_line in lyric_lines:
            best = self._best_window_match(lyric_line, whisper_words, search_from)
            if best is None or best.ratio < MIN_LINE_MATCH_RATIO:
                result.append(_LineMatch(lyric_line, None, None, best.ratio if best else 0.0))
                continue

            result.append(best)
            search_from = (best.word_end_index or search_from) + 1

        return result

    def _best_window_match(
        self,
        lyric_line: NormalizedLyricLine,
        whisper_words: list[NormalizedWhisperWord],
        search_from: int,
    ) -> _LineMatch | None:
        if not lyric_line.tokens or not whisper_words or search_from >= len(whisper_words):
            return None

        target = " ".join(lyric_line.tokens)
        token_count = len(lyric_line.tokens)
        min_size = max(1, token_count - WINDOW_PADDING_WORDS)
        max_size = min(len(whisper_words) - search_from, token_count + WINDOW_PADDING_WORDS)
        best: _LineMatch | None = None

        for start_index in range(search_from, len(whisper_words)):
            if start_index + min_size > len(whisper_words):
                break
            for size in range(min_size, max_size + 1):
                end_index = start_index + size - 1
                if end_index >= len(whisper_words):
                    break
                candidate = " ".join(
                    word.word_normalized for word in whisper_words[start_index : end_index + 1]
                )
                ratio = SequenceMatcher(None, target, candidate).ratio()
                if best is None or ratio > best.ratio:
                    best = _LineMatch(lyric_line, start_index, end_index, ratio)
                if ratio == 1.0:
                    return best

        return best

    def _build_lines(
        self,
        matches: list[_LineMatch],
        whisper_words: list[NormalizedWhisperWord],
        *,
        audio_duration: float | None,
    ) -> list[SubtitleLine]:
        lines: list[SubtitleLine] = []
        matched_positions = [index for index, match in enumerate(matches) if match.matched]

        for index, match in enumerate(matches):
            if match.matched:
                start = whisper_words[match.word_start_index or 0].start
                end = whisper_words[match.word_end_index or 0].end
                method = "sequence_match"
                confidence = match.ratio
            else:
                start, end = self._interpolate_time(
                    index,
                    matches,
                    whisper_words,
                    matched_positions,
                    audio_duration=audio_duration,
                )
                method = "interpolated"
                confidence = 0.25

            if lines and start < lines[-1].end:
                start = lines[-1].end
            if end < start:
                end = start

            lines.append(
                SubtitleLine(
                    index=len(lines) + 1,
                    start=start,
                    end=end,
                    text=match.lyric_line.original_text,
                    source="external_lyrics",
                    confidence=round(confidence, 4),
                    match_method=method,
                )
            )

        return lines

    def _interpolate_time(
        self,
        index: int,
        matches: list[_LineMatch],
        whisper_words: list[NormalizedWhisperWord],
        matched_positions: list[int],
        *,
        audio_duration: float | None,
    ) -> tuple[float, float]:
        previous_positions = [position for position in matched_positions if position < index]
        next_positions = [position for position in matched_positions if position > index]
        previous_position = previous_positions[-1] if previous_positions else None
        next_position = next_positions[0] if next_positions else None

        if previous_position is not None and next_position is not None:
            previous_match = matches[previous_position]
            next_match = matches[next_position]
            start_bound = whisper_words[previous_match.word_end_index or 0].end
            end_bound = whisper_words[next_match.word_start_index or 0].start
            slots = next_position - previous_position
            slot_index = index - previous_position
            slot_duration = max(0.0, end_bound - start_bound) / slots
            start = start_bound + slot_duration * (slot_index - 1)
            return start, start + slot_duration

        if previous_position is None and next_position is not None:
            next_match = matches[next_position]
            end_bound = whisper_words[next_match.word_start_index or 0].start
            slots = next_position + 1
            slot_duration = max(0.0, end_bound) / slots
            start = slot_duration * index
            return start, start + slot_duration

        if previous_position is not None:
            previous_match = matches[previous_position]
            start_bound = whisper_words[previous_match.word_end_index or 0].end
            end_bound = audio_duration if audio_duration is not None else (
                start_bound + DEFAULT_INTERPOLATED_DURATION * (len(matches) - previous_position)
            )
            slots = len(matches) - previous_position
            slot_index = index - previous_position
            slot_duration = max(0.0, end_bound - start_bound) / slots
            start = start_bound + slot_duration * (slot_index - 1)
            return start, start + slot_duration

        start = DEFAULT_INTERPOLATED_DURATION * index
        return start, start + DEFAULT_INTERPOLATED_DURATION

    def _build_metrics(
        self,
        lines: list[SubtitleLine],
        matches: list[_LineMatch],
        whisper_words: list[NormalizedWhisperWord],
    ) -> AlignmentMetrics:
        if not matches:
            return AlignmentMetrics(
                matched_word_ratio=0.0,
                matched_line_ratio=0.0,
                unmatched_line_count=0,
                interpolated_line_count=0,
                average_chars_per_second=0.0,
                overlap_count=0,
                alignment_score=0.0,
                low_confidence=True,
            )

        matched_matches = [match for match in matches if match.matched]
        matched_word_count = sum(
            (match.word_end_index or 0) - (match.word_start_index or 0) + 1
            for match in matched_matches
        )
        matched_line_ratio = len(matched_matches) / len(matches)
        matched_word_ratio = (
            matched_word_count / len(whisper_words)
            if whisper_words
            else 0.0
        )
        unmatched_line_count = len(matches) - len(matched_matches)
        interpolated_line_count = sum(1 for line in lines if line.match_method == "interpolated")
        overlap_count = sum(
            1 for left, right in zip(lines, lines[1:]) if right.start < left.end
        )
        total_duration = sum(max(0.0, line.end - line.start) for line in lines)
        total_chars = sum(len(line.text) for line in lines)
        average_chars_per_second = total_chars / total_duration if total_duration else 0.0
        average_match_ratio = (
            sum(match.ratio for match in matched_matches) / len(matched_matches)
            if matched_matches
            else 0.0
        )
        alignment_score = round(
            (matched_line_ratio * 0.55) + (average_match_ratio * 0.35) + (matched_word_ratio * 0.10),
            4,
        )
        return AlignmentMetrics(
            matched_word_ratio=round(matched_word_ratio, 4),
            matched_line_ratio=round(matched_line_ratio, 4),
            unmatched_line_count=unmatched_line_count,
            interpolated_line_count=interpolated_line_count,
            average_chars_per_second=round(average_chars_per_second, 4),
            overlap_count=overlap_count,
            alignment_score=alignment_score,
            low_confidence=alignment_score < LOW_CONFIDENCE_THRESHOLD,
        )
