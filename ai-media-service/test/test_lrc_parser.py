from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.subtitles.lrc_parser import parse_lrc  # noqa: E402


def test_parse_lrc_timestamps_and_text() -> None:
    lines = parse_lrc("[00:01.00]First line\n[00:03.50]Second line")

    assert len(lines) == 2
    assert lines[0].start == 1.0
    assert lines[0].end == 3.5
    assert lines[0].text == "First line"
    assert lines[1].start == 3.5
    assert lines[1].end == 5.5


def test_parse_lrc_ignores_metadata_tags() -> None:
    lines = parse_lrc("[ar:Artist]\n[ti:Title]\n[00:01.00]Lyric")

    assert len(lines) == 1
    assert lines[0].text == "Lyric"


def test_parse_lrc_supports_milliseconds_and_hours() -> None:
    lines = parse_lrc("[01:02:03.456]Late lyric\n[00:04.5]Short fraction")

    assert lines[0].start == 4.5
    assert lines[1].start == 3723.456


def test_parse_lrc_handles_duplicate_timestamps_deterministically() -> None:
    lines = parse_lrc("[00:01.00]A\n[00:01.00]B\n[00:02.00]C")

    assert [line.text for line in lines] == ["A", "B", "C"]
    assert lines[0].end == 1.0
    assert lines[1].end == 2.0
