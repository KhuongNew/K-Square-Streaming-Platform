from __future__ import annotations

import re

from ai_lyric_system.subtitles.models import SubtitleLine


DEFAULT_LRC_LINE_DURATION = 2.0
TIMESTAMP_PATTERN = re.compile(
    r"\[(?:(?P<hours>\d{1,2}):)?(?P<minutes>\d{1,2}):(?P<seconds>\d{1,2})(?:\.(?P<fraction>\d{1,3}))?\]"
)
METADATA_TAG_PATTERN = re.compile(r"^\[[a-zA-Z][a-zA-Z0-9_]*:.*\]\s*$")


def parse_lrc(lrc_text: str, *, final_line_duration: float = DEFAULT_LRC_LINE_DURATION) -> list[SubtitleLine]:
    timed_lines: list[tuple[float, str]] = []

    for raw_line in lrc_text.splitlines():
        line = raw_line.strip()
        if not line or METADATA_TAG_PATTERN.match(line):
            continue

        matches = list(TIMESTAMP_PATTERN.finditer(line))
        if not matches:
            continue

        text = TIMESTAMP_PATTERN.sub("", line).strip()
        for match in matches:
            timed_lines.append((_timestamp_to_seconds(match), text))

    timed_lines.sort(key=lambda item: item[0])
    result: list[SubtitleLine] = []
    for index, (start, text) in enumerate(timed_lines, start=1):
        if index < len(timed_lines):
            next_start = timed_lines[index][0]
            end = max(start, next_start)
        else:
            end = start + final_line_duration
        result.append(
            SubtitleLine(
                index=index,
                start=start,
                end=end,
                text=text,
                source="lrc",
                confidence=1.0,
                match_method="lrc_timestamp",
            )
        )
    return result


def _timestamp_to_seconds(match: re.Match[str]) -> float:
    hours = int(match.group("hours") or 0)
    minutes = int(match.group("minutes"))
    seconds = int(match.group("seconds"))
    fraction = match.group("fraction") or "0"
    milliseconds = int(fraction.ljust(3, "0")[:3])
    return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000
