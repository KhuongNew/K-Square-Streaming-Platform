from __future__ import annotations

import json
import platform
from typing import Any


def collect_gpu_preflight() -> dict[str, Any]:
    result: dict[str, Any] = {
        "python_version": platform.python_version(),
        "pytorch_version": None,
        "cuda_available": False,
        "cuda_runtime_version": None,
        "selected_device": "cpu",
        "gpu_name": None,
        "total_vram_gb": None,
    }
    try:
        import torch

        result["pytorch_version"] = torch.__version__
        result["cuda_available"] = bool(torch.cuda.is_available())
        result["cuda_runtime_version"] = torch.version.cuda
        if result["cuda_available"]:
            device = torch.cuda.current_device()
            properties = torch.cuda.get_device_properties(device)
            result["selected_device"] = f"cuda:{device}"
            result["gpu_name"] = properties.name
            result["total_vram_gb"] = round(properties.total_memory / (1024**3), 2)
    except Exception:
        pass
    return result


def main() -> int:
    print(json.dumps(collect_gpu_preflight(), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
