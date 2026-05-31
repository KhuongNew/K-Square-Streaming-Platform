from __future__ import annotations

import json
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.subtitles.formatter import (  # noqa: E402
    merge_short_fragments,
    post_process_lines,
    repair_timestamps,
    remove_blank_lines,
    split_long_lines,
    to_json,
    to_lrc,
    to_srt,
    to_vtt,
)
from ai_lyric_system.subtitles.models import SubtitleLine  # noqa: E402


def line(index: int, start: float, end: float, text: str) -> SubtitleLine:
    return SubtitleLine(
        index=index,
        start=start,
        end=end,
        text=text,
        source="test",
        confidence=0.9,
        match_method="unit",
    )


def test_srt_formatting() -> None:
    result = to_srt([line(1, 1.25, 2.5, "Hello")])

    assert result == "1\n00:00:01,250 --> 00:00:02,500\nHello\n"


def test_vtt_formatting() -> None:
    result = to_vtt([line(1, 1.25, 2.5, "Hello")])

    assert result == "WEBVTT\n\n00:00:01.250 --> 00:00:02.500\nHello\n"


def test_lrc_formatting() -> None:
    result = to_lrc([line(1, 61.23, 62.0, "Hello")])

    assert result == "[01:01.23]Hello\n"


def test_json_formatting() -> None:
    payload = json.loads(to_json([line(1, 1.0, 2.0, "Hello")]))

    assert payload == [
        {
            "index": 1,
            "start": 1.0,
            "end": 2.0,
            "text": "Hello",
            "source": "test",
            "confidence": 0.9,
            "match_method": "unit",
        }
    ]


def test_timestamp_repair_enforces_no_overlap_and_min_duration() -> None:
    repaired = repair_timestamps(
        [
            line(1, 1.0, 1.1, "Short"),
            line(2, 1.2, 1.4, "Overlap"),
        ],
        min_duration=0.5,
    )

    assert repaired[0].start == 1.0
    assert repaired[0].end == 1.5
    assert repaired[1].start == 1.5
    assert repaired[1].end == 2.0


def test_timestamp_repair_preserves_natural_gap() -> None:
    repaired = repair_timestamps(
        [
            line(1, 1.0, 2.0, "First"),
            line(2, 3.0, 4.0, "Second"),
        ],
        gap_threshold=0.35,
    )

    assert repaired[0].end == 2.0
    assert repaired[1].start == 3.0


def test_split_long_lines_by_punctuation_and_word_boundaries() -> None:
    original = line(
        1,
        0.0,
        6.0,
        "This line is long, it should split cleanly into smaller subtitle chunks",
    )

    split = split_long_lines([original], max_chars=32, max_words=6, target_words_min=3)

    assert len(split) == 3
    assert [item.index for item in split] == [1, 2, 3]
    assert all(len(item.text) <= 32 for item in split)
    assert all(len(item.text.split()) <= 6 for item in split)
    assert split[0].start == 0.0
    assert split[-1].end == 6.0


def test_blank_lines_removed_from_srt_vtt_json_and_lrc() -> None:
    lines = [
        line(1, 1.0, 2.0, "First"),
        line(2, 5.0, 8.0, ""),
        line(3, 12.0, 13.0, "Second"),
    ]

    assert "00:00:05" not in to_srt(lines)
    assert "00:00:05" not in to_vtt(lines)
    assert json.loads(to_json(lines)) == [
        {
            "index": 1,
            "start": 1.0,
            "end": 2.0,
            "text": "First",
            "source": "test",
            "confidence": 0.9,
            "match_method": "unit",
        },
        {
            "index": 2,
            "start": 12.0,
            "end": 13.0,
            "text": "Second",
            "source": "test",
            "confidence": 0.9,
            "match_method": "unit",
        },
    ]
    assert to_lrc(lines) == "[00:01.00]First\n[00:12.00]Second\n"


def test_blank_line_cleanup_preserves_long_gap_between_neighbors() -> None:
    processed = post_process_lines(
        [
            line(1, 1.0, 2.0, "First"),
            line(2, 5.0, 8.0, ""),
            line(3, 12.0, 13.0, "Second"),
        ]
    )

    assert [item.text for item in processed] == ["First", "Second"]
    assert processed[0].end == 2.0
    assert processed[1].start == 12.0


def test_short_fragments_merge_with_adjacent_small_gap() -> None:
    merged = merge_short_fragments(
        [
            line(1, 1.0, 1.4, "Well"),
            line(2, 1.5, 3.0, "you only need the light"),
            line(3, 3.1, 3.4, "low"),
        ],
        max_chars=42,
        max_words=9,
        gap_threshold=0.35,
    )

    assert [item.text for item in merged] == ["Well you only need the light low"]
    assert merged[0].start == 1.0
    assert merged[0].end == 3.4


def test_short_fragments_do_not_merge_across_long_gap() -> None:
    merged = merge_short_fragments(
        [
            line(1, 1.0, 1.4, "Well"),
            line(2, 3.0, 4.0, "you only need the light"),
        ],
        gap_threshold=0.35,
    )

    assert [item.text for item in merged] == ["Well", "you only need the light"]


def test_long_normal_lines_are_not_over_merged() -> None:
    merged = merge_short_fragments(
        [
            line(1, 1.0, 2.0, "This is already a complete lyric line"),
            line(2, 2.1, 3.0, "This is another complete lyric line"),
        ]
    )

    assert len(merged) == 2


def test_post_process_keeps_timestamps_monotonic() -> None:
    processed = post_process_lines(
        [
            line(1, 1.0, 1.1, "Go"),
            line(2, 1.05, 1.5, "home"),
            line(3, 3.0, 4.0, "Longer line"),
        ]
    )

    assert all(left.end <= right.start for left, right in zip(processed, processed[1:]))
    assert all(item.end >= item.start for item in processed)
