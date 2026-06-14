from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.ai_worker.celery_app import celery_app  # noqa: E402
from ai_lyric_system.hardware.gpu_diagnostics import collect_gpu_preflight  # noqa: E402


def test_celery_gpu_worker_defaults_are_single_job_safe() -> None:
    assert celery_app.conf.worker_concurrency == 1
    assert celery_app.conf.worker_prefetch_multiplier == 1
    assert celery_app.conf.task_acks_late is True
    assert celery_app.conf.task_reject_on_worker_lost is True
    assert celery_app.conf.task_soft_time_limit < celery_app.conf.task_time_limit


def test_gpu_preflight_returns_safe_stable_fields() -> None:
    result = collect_gpu_preflight()

    assert set(result) == {
        "python_version",
        "pytorch_version",
        "cuda_available",
        "cuda_runtime_version",
        "selected_device",
        "gpu_name",
        "total_vram_gb",
    }
    assert isinstance(result["cuda_available"], bool)
