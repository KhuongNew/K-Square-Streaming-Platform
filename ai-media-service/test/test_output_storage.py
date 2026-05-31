from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.storage.output_storage import OutputStorage, sanitize_task_id  # noqa: E402


def test_output_storage_persists_supported_outputs(tmp_path: Path) -> None:
    storage = OutputStorage(base_output_dir=tmp_path / "outputs")

    stored = storage.persist_job_outputs(
        task_id="task-1",
        outputs={
            "srt": "srt text",
            "vtt": "vtt text",
            "lrc": "lrc text",
            "json": {"lines": [{"text": "hello"}]},
        },
    )

    assert (tmp_path / "outputs" / "task-1" / "result.srt").read_text(encoding="utf-8") == "srt text"
    assert (tmp_path / "outputs" / "task-1" / "result.vtt").read_text(encoding="utf-8") == "vtt text"
    assert (tmp_path / "outputs" / "task-1" / "result.lrc").read_text(encoding="utf-8") == "lrc text"
    assert json.loads((tmp_path / "outputs" / "task-1" / "result.json").read_text(encoding="utf-8")) == {
        "lines": [{"text": "hello"}]
    }
    assert stored.files == {
        "srt": "outputs/task-1/result.srt",
        "vtt": "outputs/task-1/result.vtt",
        "lrc": "outputs/task-1/result.lrc",
        "json": "outputs/task-1/result.json",
    }


def test_output_storage_writes_json_string_as_text(tmp_path: Path) -> None:
    storage = OutputStorage(base_output_dir=tmp_path / "outputs")

    storage.persist_job_outputs(task_id="task-1", outputs={"json": "[1, 2]"})

    assert (tmp_path / "outputs" / "task-1" / "result.json").read_text(encoding="utf-8") == "[1, 2]"


def test_output_storage_skips_missing_and_unknown_outputs(tmp_path: Path) -> None:
    storage = OutputStorage(base_output_dir=tmp_path / "outputs")

    stored = storage.persist_job_outputs(
        task_id="task-1",
        outputs={"lrc": "lrc text", "unknown": "ignored"},
    )

    assert stored.files == {"lrc": "outputs/task-1/result.lrc"}
    assert not (tmp_path / "outputs" / "task-1" / "result.srt").exists()
    assert not (tmp_path / "outputs" / "task-1" / "unknown").exists()


def test_output_storage_writes_quality_report_when_present(tmp_path: Path) -> None:
    storage = OutputStorage(base_output_dir=tmp_path / "outputs")

    stored = storage.persist_job_outputs(
        task_id="task-1",
        outputs={},
        quality_report={"alignment_score": 1.0},
    )

    assert stored.quality_report_path == "outputs/task-1/quality_report.json"
    assert json.loads((tmp_path / "outputs" / "task-1" / "quality_report.json").read_text()) == {
        "alignment_score": 1.0
    }


def test_sanitize_task_id_prevents_path_traversal() -> None:
    assert sanitize_task_id("../bad/task") == "bad_task"
    with pytest.raises(ValueError):
        sanitize_task_id("...")
