from __future__ import annotations

import json
import re
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ai_lyric_system.core.paths import get_output_dir, get_service_root


SUPPORTED_OUTPUT_FILES = {
    "srt": "result.srt",
    "vtt": "result.vtt",
    "lrc": "result.lrc",
    "json": "result.json",
}


@dataclass(frozen=True)
class StoredOutputFiles:
    output_dir: Path
    relative_output_dir: str
    files: dict[str, str]
    quality_report_path: str | None = None


class OutputStorage:
    def __init__(self, base_output_dir: Path | None = None) -> None:
        self.base_output_dir = (base_output_dir or get_output_dir()).resolve()

    def persist_job_outputs(
        self,
        *,
        task_id: str,
        outputs: dict[str, Any],
        quality_report: dict[str, Any] | None = None,
    ) -> StoredOutputFiles:
        safe_task_id = sanitize_task_id(task_id)
        output_dir = (self.base_output_dir / safe_task_id).resolve()
        self._ensure_within_base(output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)

        files: dict[str, str] = {}
        for output_name, filename in SUPPORTED_OUTPUT_FILES.items():
            if output_name not in outputs:
                continue
            output_path = (output_dir / filename).resolve()
            self._ensure_within_base(output_path)
            self._write_output(output_path, outputs[output_name], output_name=output_name)
            files[output_name] = self._relative_path(output_path)

        quality_report_path = None
        if quality_report is not None:
            report_path = (output_dir / "quality_report.json").resolve()
            self._ensure_within_base(report_path)
            report_path.write_text(
                json.dumps(quality_report, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            quality_report_path = self._relative_path(report_path)

        return StoredOutputFiles(
            output_dir=output_dir,
            relative_output_dir=self._relative_path(output_dir),
            files=files,
            quality_report_path=quality_report_path,
        )

    def _write_output(self, output_path: Path, value: Any, *, output_name: str) -> None:
        temporary_path = output_path.with_suffix(f"{output_path.suffix}.tmp")
        if output_name == "json" and isinstance(value, (dict, list)):
            content = json.dumps(value, ensure_ascii=False, indent=2)
        else:
            content = str(value)
        try:
            temporary_path.write_text(content, encoding="utf-8")
            temporary_path.replace(output_path)
        finally:
            temporary_path.unlink(missing_ok=True)

    def cleanup_job_outputs(self, task_id: str) -> None:
        safe_task_id = sanitize_task_id(task_id)
        output_dir = (self.base_output_dir / safe_task_id).resolve()
        self._ensure_within_base(output_dir)
        if output_dir.is_dir():
            shutil.rmtree(output_dir)

    def _ensure_within_base(self, path: Path) -> None:
        path.relative_to(self.base_output_dir)

    def _relative_path(self, path: Path) -> str:
        service_root = get_service_root()
        try:
            return path.relative_to(service_root).as_posix()
        except ValueError:
            return path.relative_to(self.base_output_dir.parent).as_posix()


def sanitize_task_id(task_id: str) -> str:
    safe_value = re.sub(r"[^A-Za-z0-9_.-]+", "_", task_id).strip("._-")
    if not safe_value:
        raise ValueError("task_id is empty after sanitization")
    if safe_value in {".", ".."}:
        raise ValueError("task_id is not safe")
    return safe_value
