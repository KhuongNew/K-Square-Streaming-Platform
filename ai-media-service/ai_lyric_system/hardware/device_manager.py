from __future__ import annotations

import logging
import subprocess
from dataclasses import dataclass


logger = logging.getLogger(__name__)


MODEL_PROFILES = [
    {
        "name": "tiny",
        "label": "Nhanh nhat, do chinh xac thap nhat",
        "speed_rank": 1,
        "min_vram_gb": 1.0,
    },
    {
        "name": "base",
        "label": "Nhanh, hop voi may yeu",
        "speed_rank": 2,
        "min_vram_gb": 2.0,
    },
    {
        "name": "small",
        "label": "Can bang toc do va chat luong",
        "speed_rank": 3,
        "min_vram_gb": 3.0,
    },
    {
        "name": "medium",
        "label": "Chat luong tot, phu hop RTX 4050 6GB",
        "speed_rank": 4,
        "min_vram_gb": 5.0,
    },
    {
        "name": "large-v3",
        "label": "Chat luong cao nhat, tot hon cho audio da ngon ngu",
        "speed_rank": 5,
        "min_vram_gb": 6.0,
    },
]

LARGE_V3_SAFE_VRAM_GB = 7.0


@dataclass
class RuntimeConfig:
    device: str
    device_label: str
    gpu_name: str | None
    vram_gb: float | None
    compute_types: list[str]


def run_command(command: list[str]) -> str | None:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=True,
        )
    except (subprocess.SubprocessError, FileNotFoundError):
        return None
    return result.stdout.strip()


def detect_gpu() -> tuple[str | None, float | None]:
    output = run_command(
        [
            "nvidia-smi",
            "--query-gpu=name,memory.total",
            "--format=csv,noheader,nounits",
        ]
    )
    if not output:
        return None, None

    first_line = output.splitlines()[0]
    parts = [part.strip() for part in first_line.split(",")]
    if len(parts) < 2:
        return None, None

    gpu_name = parts[0]
    try:
        vram_gb = round(float(parts[1]) / 1024, 1)
    except ValueError:
        vram_gb = None
    return gpu_name, vram_gb


def detect_cuda_device_count() -> int:
    try:
        import ctranslate2

        return int(ctranslate2.get_cuda_device_count())
    except Exception:
        return 0


def detect_torch_cuda() -> bool:
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def build_runtime_config(device_choice: str) -> RuntimeConfig:
    gpu_name, vram_gb = detect_gpu()
    cuda_count = detect_cuda_device_count()
    cuda_available = cuda_count > 0 and detect_torch_cuda()

    if device_choice == "cuda" and not cuda_available:
        raise RuntimeError(
            "CUDA_UNAVAILABLE: AI_DEVICE=cuda was requested but PyTorch/CTranslate2 "
            "cannot access CUDA."
        )

    if device_choice == "cpu":
        return RuntimeConfig(
            device="cpu",
            device_label="CPU",
            gpu_name=gpu_name,
            vram_gb=vram_gb,
            compute_types=["int8", "default"],
        )

    if cuda_available:
        return RuntimeConfig(
            device="cuda",
            device_label=f"CUDA ({gpu_name or 'NVIDIA GPU'})",
            gpu_name=gpu_name,
            vram_gb=vram_gb,
            compute_types=["float16", "int8_float16", "default"],
        )

    return RuntimeConfig(
        device="cpu",
        device_label="CPU (fallback)",
        gpu_name=gpu_name,
        vram_gb=vram_gb,
        compute_types=["int8", "default"],
    )


def recommend_model(runtime: RuntimeConfig) -> str:
    if runtime.device != "cuda":
        return "small"

    vram_gb = runtime.vram_gb or 0
    if vram_gb >= 8:
        return "large-v3"
    if vram_gb >= 5:
        return "medium"
    if vram_gb >= 3:
        return "small"
    return "base"


def resolve_model_name(
    requested_model: str,
    runtime: RuntimeConfig,
    force_large_v3: bool,
) -> str:
    if (
        requested_model == "large-v3"
        and runtime.device == "cuda"
        and (runtime.vram_gb or 0) < LARGE_V3_SAFE_VRAM_GB
    ):
        if force_large_v3:
            logger.warning(
                "Dang ep chay large-v3 tren GPU %.1f GB VRAM. Qua trinh khoi tao co the rat cham hoac bi treo.",
                runtime.vram_gb or 0.0,
            )
            return requested_model

        logger.warning(
            "RTX 4050 6GB khong du an toan de nap large-v3 bang faster-whisper tren CUDA."
        )
        logger.warning(
            "Tu dong doi sang model 'medium' de tranh treo khi khoi tao. "
            "Neu van muon thu large-v3, chay them --force-large-v3."
        )
        return "medium"

    return requested_model


def build_compute_type_order(runtime: RuntimeConfig, model_name: str) -> list[str]:
    if runtime.device != "cuda":
        return runtime.compute_types

    vram_gb = runtime.vram_gb or 0
    if model_name == "large-v3" and vram_gb < LARGE_V3_SAFE_VRAM_GB:
        return ["int8_float16", "int8", "float16", "default"]
    if model_name in {"medium", "small"}:
        return ["float16", "int8_float16", "default"]
    return runtime.compute_types
