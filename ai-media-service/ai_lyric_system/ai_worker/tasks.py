from __future__ import annotations

import os
import sys

# --- HACK
FFMPEG_BIN_PATH = r"C:\ffmpeg\bin"  

if os.path.exists(FFMPEG_BIN_PATH):
    os.environ["PATH"] = FFMPEG_BIN_PATH + os.pathsep + os.environ["PATH"]
    if sys.platform == 'win32':
        os.add_dll_directory(FFMPEG_BIN_PATH)
else:
    print(f"Không tìm thấy thư mục FFmpeg tại {FFMPEG_BIN_PATH}")

import argparse
import gc
import json
import logging
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import redis

from ai_lyric_system.ai_models.whisper_engine import LyricTranscriber
from ai_lyric_system.core.paths import resolve_service_path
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
MODELS_DIR = resolve_service_path("models")
DEMUCS_COMMAND = os.getenv("DEMUCS_COMMAND", "demucs")
redis_client = redis.Redis(
    host=os.getenv("REDIS_HOST", "localhost"),
    port=int(os.getenv("REDIS_PORT", "6379")),
    db=int(os.getenv("REDIS_DB", "0")),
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
        "vad": True,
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


def resolve_command(command: str) -> str | None:
    command_path = Path(command)
    if command_path.is_file():
        return str(command_path.resolve())

    found = shutil.which(command)
    if found is not None:
        return found

    scripts_dir = Path(sys.executable).resolve().parent
    for suffix in (".exe", ".cmd", ".bat", ""):
        candidate = scripts_dir / f"{command}{suffix}"
        if candidate.is_file():
            return str(candidate)

    return None


def demucs_is_available() -> bool:
    return resolve_command(DEMUCS_COMMAND) is not None


def extract_vocals(audio_path: Path) -> Path:
    demucs_command = resolve_command(DEMUCS_COMMAND)
    if demucs_command is None:
        raise RuntimeError(f"Khong tim thay lenh '{DEMUCS_COMMAND}' de tach vocal.")

    safe_stem = audio_path.stem[:32]
    demucs_out = audio_path.parent / f"demucs_out_{safe_stem}"
    short_audio = audio_path.parent / f"short_{safe_stem}{audio_path.suffix}"
    shutil.copy2(audio_path, short_audio)
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    try:
        subprocess.run(
            [
                demucs_command,
                "--two-stems=vocals",
                "-n",
                "htdemucs",
                "-o",
                str(demucs_out),
                str(short_audio),
            ],
            check=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=env,
        )
    except subprocess.CalledProcessError as exc:
        error_msg = f"STDOUT:\n{exc.stdout}\nSTDERR:\n{exc.stderr}"
        raise RuntimeError(
            f"Demucs tách nhạc thất bại. Lỗi chi tiết:\n{error_msg}"
        ) from exc
    except FileNotFoundError as exc:
        raise RuntimeError(f"Khong tim thay lenh '{DEMUCS_COMMAND}' de tach vocal.") from exc
    finally:
        if short_audio.exists():
            short_audio.unlink()

    vocals_path = demucs_out / "htdemucs" / short_audio.stem / "vocals.wav"
    if not vocals_path.exists():
        raise FileNotFoundError(
            f"Không tìm thấy file vocal: {vocals_path}"
        )
    return vocals_path


def normalize_audio(audio_path: Path) -> Path:
    """
    Chuẩn hóa vocal để tối ưu cho Whisper/Faster-Whisper:
    - Loudness normalization
    - Mono channel
    - 16kHz sample rate
    - PCM 16-bit WAV
    """

    norm_path = audio_path.parent / f"{audio_path.stem}_norm.wav"

    try:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(audio_path),
                "-af",
                "loudnorm=I=-16:LRA=11:TP=-1.5",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-c:a",
                "pcm_s16le",
                str(norm_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=os.environ,
        )
    except subprocess.CalledProcessError as exc:
        error_msg = f"STDOUT:\n{exc.stdout}\nSTDERR:\n{exc.stderr}"
        raise RuntimeError(
            f"FFmpeg chuẩn hóa âm thanh thất bại. Lỗi chi tiết:\n{error_msg}"
        ) from exc
    except FileNotFoundError as exc:
        raise RuntimeError(
            "Không tìm thấy lệnh 'ffmpeg'. Hãy kiểm tra FFmpeg đã được cài và thêm vào PATH."
        ) from exc

    if not norm_path.exists():
        raise FileNotFoundError(
            f"Không tìm thấy file sau khi chuẩn hóa: {norm_path}"
        )

    return norm_path


@celery_app.task(bind=True, name="process_audio_task")
def process_audio_task(self: Any, audio_path: str, config_dict: dict[str, Any]) -> dict[str, Any]:
    temp_audio_path = Path(audio_path).resolve()
    demucs_out = temp_audio_path.parent / f"demucs_out_{temp_audio_path.stem[:32]}"
    task_id = self.request.id
    demucs_available = demucs_is_available()

    def publish_segment(segment_data: dict[str, Any]) -> None:
        try:
            payload = json.dumps({
                "type": "segment",
                "data": segment_data,
            })
            redis_client.publish(f"stream:{task_id}", payload)
        except Exception:
            logger.warning("Khong the publish realtime segment cho task %s", task_id, exc_info=True)

    def publish_status(
        status: str,
        message: str | None = None,
        error: str | None = None,
    ) -> None:
        try:
            payload: dict[str, Any] = {
                "type": "status",
                "status": status,
            }
            if message is not None:
                payload["message"] = message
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
        if not temp_audio_path.exists():
            raise FileNotFoundError(
                f"Khong tim thay file audio tam: {temp_audio_path}. "
                "Hay restart API/worker va gui lai request neu task nay duoc tao truoc khi restructure."
            )

        normalized_config, runtime = _normalize_config(config_dict)
        transcriber, compute_type = _create_transcriber(
            model_name=normalized_config["model"],
            runtime=runtime,
        )

        if demucs_available:
            publish_status("PROCESSING", "Dang tach vocal bang Demucs...")
            try:
                audio_for_transcribe = extract_vocals(temp_audio_path)
            except Exception as exc:
                logger.warning(
                    "Demucs that bai, bo qua tach vocal va transcribe audio goc: %s",
                    exc,
                    exc_info=True,
                )
                publish_status(
                    "PROCESSING",
                    "Demucs loi, dang transcribe audio goc.",
                )
                audio_for_transcribe = temp_audio_path
        else:
            logger.warning(
                "Khong tim thay lenh '%s'; bo qua tach vocal va transcribe audio goc.",
                DEMUCS_COMMAND,
            )
            publish_status(
                "PROCESSING",
                "Khong tim thay Demucs, dang transcribe audio goc.",
            )
            audio_for_transcribe = temp_audio_path

        publish_status("PROCESSING", "Dang chuan hoa am thanh...")
        norm_vocal_path = normalize_audio(audio_for_transcribe)

        args_mock = argparse.Namespace(**normalized_config)
        segments, info = transcriber.transcribe(
            norm_vocal_path,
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
        publish_status("FAILED", error=str(exc))
        logger.exception("Task transcribe that bai cho file tam %s", temp_audio_path)
        raise
    finally:
        try:
            if os.path.exists(temp_audio_path):
                os.remove(temp_audio_path)
        except Exception:
            logger.warning("Khong the xoa file tam %s", temp_audio_path, exc_info=True)

        shutil.rmtree(demucs_out, ignore_errors=True)
        _cleanup_cuda_cache()
        gc.collect()
