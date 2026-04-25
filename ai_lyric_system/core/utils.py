from __future__ import annotations

import logging
import re
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any


logger = logging.getLogger(__name__)


class ProgressHeartbeat:
    def __init__(self, label: str, interval_seconds: int = 15) -> None:
        self.label = label
        self.interval_seconds = interval_seconds
        self.started_at = 0.0
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def __enter__(self) -> "ProgressHeartbeat":
        self.started_at = time.monotonic()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=1)
        elapsed = time.monotonic() - self.started_at
        logger.info("  -> Hoan tat %s sau %.1fs", self.label, elapsed)

    def _run(self) -> None:
        while not self._stop_event.wait(self.interval_seconds):
            elapsed = time.monotonic() - self.started_at
            logger.info("  ... %s, da chay %.0fs", self.label, elapsed)


def format_seconds(seconds: float | None) -> str:
    if seconds is None:
        seconds = 0.0
    total_milliseconds = int(round(max(seconds, 0.0) * 1000))
    hours, remainder = divmod(total_milliseconds, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    secs, milliseconds = divmod(remainder, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02}.{milliseconds:03}"


def format_srt_timestamp(seconds: float) -> str:
    return format_seconds(seconds).replace(".", ",")


def clean_text(text: str) -> str:
    return " ".join(text.strip().split())


def sanitize_output_name(name: str, max_length: int = 120) -> str:
    cleaned = re.sub(r'[<>:"/\\\\|?*]+', "_", name)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().rstrip(". ")
    if not cleaned:
        cleaned = "output"
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length].rstrip(". _-")
    return cleaned or "output"


def build_output_path(output_stem: Path, suffix: str) -> Path:
    return output_stem.parent / f"{output_stem.name}{suffix}"


def make_output_stem(audio_path: Path, output_dir: Path) -> Path:
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    safe_stem = sanitize_output_name(audio_path.stem)
    base_name = f"{safe_stem}_{timestamp}"
    output_stem = output_dir / base_name
    suffix_index = 1

    while any(
        candidate.exists()
        for candidate in (
            build_output_path(output_stem, ".lyrics.txt"),
            build_output_path(output_stem, ".srt"),
            build_output_path(output_stem, ".json"),
        )
    ):
        output_stem = output_dir / f"{base_name}_{suffix_index}"
        suffix_index += 1

    return output_stem


def detect_script_language(text: str) -> str | None:
    if not text:
        return None

    codepoints = [ord(char) for char in text if not char.isspace()]
    if not codepoints:
        return None

    if any(0xAC00 <= cp <= 0xD7AF or 0x1100 <= cp <= 0x11FF for cp in codepoints):
        return "ko"
    if any(0x3040 <= cp <= 0x30FF for cp in codepoints):
        return "ja"
    if any(0x4E00 <= cp <= 0x9FFF for cp in codepoints):
        return "zh"
    if any(0x0E00 <= cp <= 0x0E7F for cp in codepoints):
        return "th"
    if any(0x0600 <= cp <= 0x06FF for cp in codepoints):
        return "ar"
    if any(0x0590 <= cp <= 0x05FF for cp in codepoints):
        return "he"
    if any(0x0900 <= cp <= 0x097F for cp in codepoints):
        return "hi"
    if any(0x0370 <= cp <= 0x03FF for cp in codepoints):
        return "el"

    vietnamese_specific_chars = set(
        "\u0103\u00e2\u00ea\u00f4\u01a1\u01b0\u0111\u0102\u00c2\u00ca\u00d4\u01a0\u01af\u0110"
    )
    if any(char in vietnamese_specific_chars for char in text):
        return "vi"

    return None
