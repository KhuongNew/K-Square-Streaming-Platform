from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class SubtitleLine:
    index: int
    start: float
    end: float
    text: str
    source: str = "unknown"
    confidence: float | None = None
    match_method: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
