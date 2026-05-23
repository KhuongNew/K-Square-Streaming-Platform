from __future__ import annotations

import argparse
import gc
import json
import logging
import os
from pathlib import Path
from typing import Any

import redis

from ai_lyric_system.ai_models.whisper_engine import LyricTranscriber
from ai_lyric_system.database.hasher import generate_audio_hash, generate_config_hash
from ai_lyric_system.database.local_cache import save_to_cache
from ai_lyric_system.hardware.device_manager import (
    build_compute_type_order,
    build_runtime_config,
    recommend_model,
    resolve_model_name,
)

from .celery_app import celery_app


logger = logging.getLogger(__name__)
MODELS_DIR = (Path.cwd() / "models").resolve()
redis_client = redis.Redis(
    host="localhost",
    port=6379,
    db=0,
    decode_responses=True,
)


def _normalize_config(config_dict: dict[str, Any]) -> tuple[dict[str, Any], Any]:
    runtime = build_runtime_config("auto")
    requested_model = str(config_dict.get("model", "medium") or "medium")
    if requested_model == "auto":
        requested_model = recommend_model(runtime)

    normalized_config: dict[str, Any] = {
        "model": resolve_model_name(requested_model, runtime, False),
        "task": str(config_dict.get("task", "transcribe") or "transcribe"),
        "language": config_dict.get("language"),
        "word_timestamps": bool(config_dict.get("word_timestamps", False)),
        "vad": bool(config_dict.get("vad", False)),
        "beam_size": int(config_dict.get("beam_size", 5)),
    }
    return normalized_config, runtime


def _create_transcriber(
    model_name: str,
    runtime: Any,
) -> tuple[LyricTranscriber, str]:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    errors: list[str] = []
    for compute_type in build_compute_type_order(runtime, model_name):
        try:
            transcriber = LyricTranscriber(
                model_name=model_name,
                device=runtime.device,
                compute_type=compute_type,
                download_root=MODELS_DIR,
                local_files_only=False,
            )
            return transcriber, compute_type
        except Exception as exc:
            errors.append(f"{compute_type}: {exc}")

    raise RuntimeError(
        "Khong the khoi tao WhisperModel voi cac compute type da thu:\n"
        + "\n".join(errors)
    )


def _build_payload(
    *,
    audio_hash: str,
    cache_key: str,
    config_hash: str,
    normalized_config: dict[str, Any],
    runtime: Any,
    compute_type: str,
    info: Any,
    segments: list[dict[str, Any]],
) -> dict[str, Any]:
    duration = getattr(info, "duration", None)
    return {
        "audio_hash": audio_hash,
        "cache_key": cache_key,
        "config_hash": config_hash,
        "model": normalized_config["model"],
        "task": normalized_config["task"],
        "language": getattr(info, "language", None),
        "language_probability": getattr(info, "language_probability", None),
        "all_language_probs": getattr(info, "all_language_probs", None),
        "word_timestamps": normalized_config["word_timestamps"],
        "vad": normalized_config["vad"],
        "beam_size": normalized_config["beam_size"],
        "device": runtime.device,
        "device_label": runtime.device_label,
        "gpu_name": runtime.gpu_name,
        "vram_gb": runtime.vram_gb,
        "compute_type": compute_type,
        "duration_seconds": float(duration) if duration is not None else None,
        "segment_count": len(segments),
        "segments": segments,
    }


def _cleanup_cuda_cache() -> None:
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        logger.debug("Bo qua cleanup CUDA cache vi torch/CUDA khong san sang.", exc_info=True)


@celery_app.task(bind=True, name="process_audio_task")
def process_audio_task(self: Any, audio_path: str, config_dict: dict[str, Any]) -> dict[str, Any]:
    temp_audio_path = Path(audio_path).resolve()
    task_id = self.request.id

    def publish_segment(segment_data: dict[str, Any]) -> None:
        try:
            payload = json.dumps({
                "type": "segment",
                "data": segment_data,
            })
            redis_client.publish(f"stream:{task_id}", payload)
        except Exception:
            logger.warning("Khong the publish realtime segment cho task %s", task_id, exc_info=True)

    def publish_status(status: str, error: str | None = None) -> None:
        try:
            payload: dict[str, Any] = {
                "type": "status",
                "status": status,
            }
            if error is not None:
                payload["error"] = error
            redis_client.publish(f"stream:{task_id}", json.dumps(payload))
        except Exception:
            logger.warning(
                "Khong the publish realtime status %s cho task %s",
                status,
                task_id,
                exc_info=True,
            )

    try:
        normalized_config, runtime = _normalize_config(config_dict)
        transcriber, compute_type = _create_transcriber(
            model_name=normalized_config["model"],
            runtime=runtime,
        )

        args_mock = argparse.Namespace(**normalized_config)
        segments, info = transcriber.transcribe(
            temp_audio_path,
            args_mock,
            segment_callback=publish_segment,
        )

        audio_hash = generate_audio_hash(temp_audio_path)
        config_hash = generate_config_hash(normalized_config)
        cache_key = f"{audio_hash}_{config_hash}"

        payload = _build_payload(
            audio_hash=audio_hash,
            cache_key=cache_key,
            config_hash=config_hash,
            normalized_config=normalized_config,
            runtime=runtime,
            compute_type=compute_type,
            info=info,
            segments=segments,
        )
        save_to_cache(cache_key, audio_hash, config_hash, payload)
        publish_status("COMPLETED")
        return payload
    except Exception as exc:
        publish_status("FAILED", str(exc))
        logger.exception("Task transcribe that bai cho file tam %s", temp_audio_path)
        raise
    finally:
        try:
            if os.path.exists(temp_audio_path):
                os.remove(temp_audio_path)
        except Exception:
            logger.warning("Khong the xoa file tam %s", temp_audio_path, exc_info=True)

        _cleanup_cuda_cache()
        gc.collect()
