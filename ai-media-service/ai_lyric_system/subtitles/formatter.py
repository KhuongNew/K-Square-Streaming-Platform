from __future__ import annotations

import json
import re

from ai_lyric_system.subtitles.models import SubtitleLine


DEFAULT_MAX_CHARS_PER_LINE = 42
DEFAULT_TARGET_WORDS_MIN = 4
DEFAULT_MAX_WORDS_PER_LINE = 9
DEFAULT_MIN_DURATION = 0.5
DEFAULT_GAP_THRESHOLD = 0.35
DEFAULT_SHORT_FRAGMENT_MAX_WORDS = 1
DEFAULT_SHORT_FRAGMENT_MAX_CHARS = 5


def repair_timestamps(
    lines: list[SubtitleLine],
    *,
    min_duration: float = DEFAULT_MIN_DURATION,
    gap_threshold: float = DEFAULT_GAP_THRESHOLD,
    audio_duration: float | None = None,
) -> list[SubtitleLine]:
    repaired: list[SubtitleLine] = []
    previous_end = 0.0

    for line in lines:
        start = max(0.0, line.start)
        end = max(start, line.end)

        if repaired:
            previous_original_end = repaired[-1].end
            original_gap = start - previous_original_end
            if start < previous_end:
                start = previous_end
            elif original_gap >= gap_threshold:
                start = max(start, previous_end)
            else:
                start = max(start, previous_end)

        min_end = start + min_duration
        if end < min_end:
            end = min_end

        if audio_duration is not None:
            end = min(end, audio_duration)
            if start > end:
                start = end

        repaired.append(_replace_line(line, index=len(repaired) + 1, start=start, end=end))
        previous_end = end

    return repaired


def split_long_lines(
    lines: list[SubtitleLine],
    *,
    max_chars: int = DEFAULT_MAX_CHARS_PER_LINE,
    max_words: int = DEFAULT_MAX_WORDS_PER_LINE,
    target_words_min: int = DEFAULT_TARGET_WORDS_MIN,
) -> list[SubtitleLine]:
    result: list[SubtitleLine] = []

    for line in lines:
        parts = _split_text(
            line.text,
            max_chars=max_chars,
            max_words=max_words,
            target_words_min=target_words_min,
        )
        if len(parts) == 1:
            result.append(_replace_line(line, index=len(result) + 1))
            continue

        duration = max(0.0, line.end - line.start)
        total_words = sum(max(1, len(part.split())) for part in parts)
        cursor = line.start
        for part in parts:
            weight = max(1, len(part.split())) / total_words
            part_duration = duration * weight
            end = line.end if part == parts[-1] else cursor + part_duration
            result.append(
                _replace_line(
                    line,
                    index=len(result) + 1,
                    start=cursor,
                    end=end,
                    text=part,
                )
            )
            cursor = end

    return result


def remove_blank_lines(lines: list[SubtitleLine]) -> list[SubtitleLine]:
    result: list[SubtitleLine] = []
    for line in lines:
        if not line.text.strip():
            continue
        result.append(_replace_line(line, index=len(result) + 1))
    return result


def merge_short_fragments(
    lines: list[SubtitleLine],
    *,
    max_chars: int = DEFAULT_MAX_CHARS_PER_LINE,
    max_words: int = DEFAULT_MAX_WORDS_PER_LINE,
    short_max_words: int = DEFAULT_SHORT_FRAGMENT_MAX_WORDS,
    short_max_chars: int = DEFAULT_SHORT_FRAGMENT_MAX_CHARS,
    gap_threshold: float = DEFAULT_GAP_THRESHOLD,
) -> list[SubtitleLine]:
    cleaned = remove_blank_lines(lines)
    result: list[SubtitleLine] = []
    index = 0

    while index < len(cleaned):
        current = cleaned[index]
        if _is_short_fragment(current, short_max_words=short_max_words, short_max_chars=short_max_chars):
            if result and _can_merge(
                result[-1],
                current,
                max_chars=max_chars,
                max_words=max_words,
                gap_threshold=gap_threshold,
            ):
                result[-1] = _merge_lines(result[-1], current, index=len(result))
                index += 1
                continue

            if index + 1 < len(cleaned) and _can_merge(
                current,
                cleaned[index + 1],
                max_chars=max_chars,
                max_words=max_words,
                gap_threshold=gap_threshold,
            ):
                result.append(_merge_lines(current, cleaned[index + 1], index=len(result) + 1))
                index += 2
                continue

        result.append(_replace_line(current, index=len(result) + 1))
        index += 1

    return result


def post_process_lines(
    lines: list[SubtitleLine],
    *,
    max_chars: int = DEFAULT_MAX_CHARS_PER_LINE,
    max_words: int = DEFAULT_MAX_WORDS_PER_LINE,
    target_words_min: int = DEFAULT_TARGET_WORDS_MIN,
    min_duration: float = DEFAULT_MIN_DURATION,
    gap_threshold: float = DEFAULT_GAP_THRESHOLD,
    audio_duration: float | None = None,
) -> list[SubtitleLine]:
    processed = remove_blank_lines(lines)
    processed = repair_timestamps(
        processed,
        min_duration=min_duration,
        gap_threshold=gap_threshold,
        audio_duration=audio_duration,
    )
    processed = merge_short_fragments(
        processed,
        max_chars=max_chars,
        max_words=max_words,
        gap_threshold=gap_threshold,
    )
    processed = repair_timestamps(
        processed,
        min_duration=min_duration,
        gap_threshold=gap_threshold,
        audio_duration=audio_duration,
    )
    processed = split_long_lines(
        processed,
        max_chars=max_chars,
        max_words=max_words,
        target_words_min=target_words_min,
    )
    return repair_timestamps(
        processed,
        min_duration=min_duration,
        gap_threshold=gap_threshold,
        audio_duration=audio_duration,
    )


def to_srt(lines: list[SubtitleLine]) -> str:
    lines = remove_blank_lines(lines)
    blocks = []
    for index, line in enumerate(lines, start=1):
        blocks.append(
            "\n".join(
                [
                    str(index),
                    f"{format_srt_timestamp(line.start)} --> {format_srt_timestamp(line.end)}",
                    line.text,
                ]
            )
        )
    return "\n\n".join(blocks).strip() + ("\n" if blocks else "")


def to_vtt(lines: list[SubtitleLine]) -> str:
    lines = remove_blank_lines(lines)
    blocks = ["WEBVTT"]
    for line in lines:
        blocks.append(
            "\n".join(
                [
                    f"{format_vtt_timestamp(line.start)} --> {format_vtt_timestamp(line.end)}",
                    line.text,
                ]
            )
        )
    return "\n\n".join(blocks).strip() + "\n"


def to_lrc(lines: list[SubtitleLine]) -> str:
    lines = remove_blank_lines(lines)
    return "".join(f"{format_lrc_timestamp(line.start)}{line.text}\n" for line in lines)


def to_json(lines: list[SubtitleLine], *, indent: int | None = 2) -> str:
    lines = remove_blank_lines(lines)
    return json.dumps([line.to_dict() for line in lines], ensure_ascii=False, indent=indent)


def format_srt_timestamp(seconds: float) -> str:
    return _format_timestamp(seconds, separator=",")


def format_vtt_timestamp(seconds: float) -> str:
    return _format_timestamp(seconds, separator=".")


def format_lrc_timestamp(seconds: float) -> str:
    total_centiseconds = int(round(max(0.0, seconds) * 100))
    minutes, remainder = divmod(total_centiseconds, 6000)
    secs, centiseconds = divmod(remainder, 100)
    return f"[{minutes:02}:{secs:02}.{centiseconds:02}]"


def _format_timestamp(seconds: float, *, separator: str) -> str:
    total_milliseconds = int(round(max(0.0, seconds) * 1000))
    hours, remainder = divmod(total_milliseconds, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, milliseconds = divmod(remainder, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02}{separator}{milliseconds:03}"


def _split_text(
    text: str,
    *,
    max_chars: int,
    max_words: int,
    target_words_min: int,
) -> list[str]:
    cleaned = " ".join(text.split())
    words = cleaned.split()
    if len(cleaned) <= max_chars and len(words) <= max_words:
        return [cleaned]

    parts: list[str] = []
    remaining = cleaned
    while remaining:
        if len(remaining) <= max_chars and len(remaining.split()) <= max_words:
            parts.append(remaining)
            break

        split_at = _find_split_index(
            remaining,
            max_chars=max_chars,
            max_words=max_words,
            target_words_min=target_words_min,
        )
        part = remaining[:split_at].strip(" ,;:.!?")
        if not part:
            part = remaining[:max_chars].strip()
            split_at = len(part)
        parts.append(part)
        remaining = remaining[split_at:].strip(" ,;:.!?")

    return [part for part in parts if part]


def _find_split_index(
    text: str,
    *,
    max_chars: int,
    max_words: int,
    target_words_min: int,
) -> int:
    words = text.split()
    word_limit_index = len(" ".join(words[:max_words]))
    hard_limit = min(max_chars, word_limit_index)
    hard_limit = max(hard_limit, len(" ".join(words[:target_words_min])))

    search_area = text[: min(len(text), hard_limit + 1)]
    punctuation_matches = list(re.finditer(r"[,;:.!?]\s+", search_area))
    if punctuation_matches:
        return punctuation_matches[-1].end()

    space_index = search_area.rfind(" ")
    if space_index > 0:
        return space_index

    return min(len(text), max_chars)


def _is_short_fragment(
    line: SubtitleLine,
    *,
    short_max_words: int,
    short_max_chars: int,
) -> bool:
    text = " ".join(line.text.split())
    return len(text.split()) <= short_max_words or len(text) <= short_max_chars


def _can_merge(
    left: SubtitleLine,
    right: SubtitleLine,
    *,
    max_chars: int,
    max_words: int,
    gap_threshold: float,
) -> bool:
    if right.start < left.end:
        gap = 0.0
    else:
        gap = right.start - left.end
    if gap > gap_threshold:
        return False

    combined_text = _combine_text(left.text, right.text)
    if len(combined_text) > max_chars:
        return False
    if len(combined_text.split()) > max_words:
        return False
    return True


def _merge_lines(left: SubtitleLine, right: SubtitleLine, *, index: int) -> SubtitleLine:
    confidence_values = [value for value in (left.confidence, right.confidence) if value is not None]
    confidence = min(confidence_values) if confidence_values else None
    return SubtitleLine(
        index=index,
        start=left.start,
        end=max(left.end, right.end),
        text=_combine_text(left.text, right.text),
        source=left.source,
        confidence=confidence,
        match_method=left.match_method or right.match_method,
    )


def _combine_text(left: str, right: str) -> str:
    return " ".join(part.strip() for part in (left, right) if part.strip())


def _replace_line(
    line: SubtitleLine,
    *,
    index: int,
    start: float | None = None,
    end: float | None = None,
    text: str | None = None,
) -> SubtitleLine:
    return SubtitleLine(
        index=index,
        start=line.start if start is None else start,
        end=line.end if end is None else end,
        text=line.text if text is None else text,
        source=line.source,
        confidence=line.confidence,
        match_method=line.match_method,
    )
