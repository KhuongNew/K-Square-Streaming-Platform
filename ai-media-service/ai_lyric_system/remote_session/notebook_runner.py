"""GPU Faster-Whisper + optional Demucs runner for Kaggle/Colab Session API."""
from __future__ import annotations

import gc
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
from typing import Any, Callable


_MODEL_LOCK = threading.Lock()
_MODEL_CACHE: dict[tuple[str, str, str], Any] = {}


def detect_gpu_info() -> dict[str, Any]:
    try:
        import torch

        if torch.cuda.is_available():
            return {
                "device": "cuda",
                "gpu_name": str(torch.cuda.get_device_name(0)),
                "cuda_version": str(getattr(torch.version, "cuda", "") or ""),
            }
    except Exception:
        pass
    return {"device": "cpu", "gpu_name": "CPU", "cuda_version": ""}


def loaded_model_names() -> list[str]:
    with _MODEL_LOCK:
        return [f"{name} ({device}/{compute})" for name, device, compute in _MODEL_CACHE]


def _get_whisper_model(model_name: str, device: str, compute_type: str) -> Any:
    from faster_whisper import WhisperModel

    key = (model_name, device, compute_type)
    with _MODEL_LOCK:
        cached = _MODEL_CACHE.get(key)
        if cached is not None:
            return cached
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
        _MODEL_CACHE[key] = model
        return model


def _separate_vocals_demucs(audio_path: Path, work_dir: Path, device: str) -> Path | None:
    out_dir = work_dir / "demucs_out"
    out_dir.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable,
        "-m",
        "demucs.separate",
        "-n",
        "htdemucs",
        "--two-stems",
        "vocals",
        "-d",
        device,
        "-o",
        str(out_dir),
        str(audio_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        return None
    candidates = list(out_dir.rglob("vocals.*"))
    return candidates[0] if candidates else None


def _release_gpu_cache() -> None:
    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass


def run_notebook_transcription(
    audio_path: Path,
    spec: dict[str, Any],
    progress_cb: Callable[[int, str], None] | None = None,
) -> dict[str, Any]:
    gpu = detect_gpu_info()
    device = gpu["device"]
    compute_type = "float16" if device == "cuda" else "int8"
    model_name = str(spec.get("whisper_model") or "medium")
    profile = str(spec.get("whisper_profile") or "lyrics_vad_off")
    enable_demucs = bool(spec.get("enable_demucs", False))
    language = spec.get("language") or None

    warnings: list[str] = []
    used_demucs = False
    transcribe_input = audio_path

    with tempfile.TemporaryDirectory(prefix="ksquare-work-") as tmp_dir:
        if enable_demucs:
            if progress_cb:
                progress_cb(20, "demucs_separating")
            vocals = _separate_vocals_demucs(audio_path, Path(tmp_dir), device)
            if vocals is not None and vocals.is_file():
                transcribe_input = vocals
                used_demucs = True
            else:
                warnings.append("Demucs separation unavailable or failed; using original audio")

        if progress_cb:
            progress_cb(40, "loading_whisper")
        model = _get_whisper_model(model_name, device, compute_type)

        if progress_cb:
            progress_cb(55, "transcribing")
        vad_filter = profile == "lyrics_vad_on"
        options: dict[str, Any] = {
            "word_timestamps": True,
            "beam_size": 5,
            "condition_on_previous_text": False,
            "vad_filter": vad_filter,
            "initial_prompt": "Accurate song lyrics without repetition.",
        }
        if language:
            options["language"] = str(language)

        segments_iter, info = model.transcribe(str(transcribe_input), **options)
        segments: list[dict[str, Any]] = []
        for seg in segments_iter:
            text = " ".join(str(getattr(seg, "text", "") or "").split())
            if not text:
                continue
            words_list = []
            for w in getattr(seg, "words", None) or []:
                word_text = " ".join(str(getattr(w, "word", "") or "").split())
                if not word_text:
                    continue
                words_list.append(
                    {
                        "word": word_text,
                        "start": float(getattr(w, "start", 0.0)),
                        "end": float(getattr(w, "end", 0.0)),
                        "probability": float(getattr(w, "probability", 0.0)),
                    }
                )
            segments.append(
                {
                    "start": float(getattr(seg, "start", 0.0)),
                    "end": float(getattr(seg, "end", 0.0)),
                    "text": text,
                    "words": words_list,
                }
            )

        if progress_cb:
            progress_cb(95, "finalizing")

        _release_gpu_cache()
        shutil.rmtree(tmp_dir, ignore_errors=True)

        return {
            "segments": segments,
            "language": getattr(info, "language", language),
            "duration": getattr(info, "duration", None),
            "used_demucs": used_demucs,
            "model": model_name,
            "device": device,
            "gpu_name": gpu["gpu_name"],
            "warnings": warnings,
        }
