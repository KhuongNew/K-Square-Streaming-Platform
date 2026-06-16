from __future__ import annotations

from typing import Any


MAX_PREVIEW_LINES = 500
MAX_PREVIEW_TEXT_LENGTH = 2000


def lines_from_subtitle_lines(lines: list[Any]) -> list[dict[str, Any]]:
    return [
        {
            "index": index,
            "startMs": _seconds_to_ms(getattr(line, "start")),
            "endMs": _seconds_to_ms(getattr(line, "end")),
            "text": str(getattr(line, "text", "")).strip()[:MAX_PREVIEW_TEXT_LENGTH],
        }
        for index, line in enumerate(lines[:MAX_PREVIEW_LINES])
        if str(getattr(line, "text", "")).strip()
    ]


def _seconds_to_ms(value: Any) -> int:
    number = float(value)
    return max(0, int(round(number * 1000)))
