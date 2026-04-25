from __future__ import annotations

import argparse
import json
import logging
import os
import re
import signal
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("TQDM_DISABLE", "1")

try:
    import av
except ImportError as exc:
    raise SystemExit(
        "Thieu dependency 'av'. Hay cai dat PyAV de doc metadata audio truoc khi chay CLI."
    ) from exc

from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio
from tqdm import tqdm

tqdm.monitor_interval = 0

logger = logging.getLogger(__name__)


AUDIO_EXTENSIONS = {
    ".aac",
    ".flac",
    ".m4a",
    ".mp3",
    ".mp4",
    ".mpeg",
    ".ogg",
    ".wav",
    ".webm",
    ".wma",
}
INPUT_DIR_NAME = "input"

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

SAMPLE_RATE = 16_000
SEGMENT_LANGUAGE_MIN_DURATION = 0.8
SEGMENT_LANGUAGE_PAD_SECONDS = 0.25
SEGMENT_LANGUAGE_MAX_WINDOW = 12.0
SEGMENT_LANGUAGE_MIN_PROBABILITY = 0.55
SEGMENT_LANGUAGE_MIN_AUDIO_DURATION = 2.0
LARGE_V3_SAFE_VRAM_GB = 7.0


@dataclass
class RuntimeConfig:
    device: str
    device_label: str
    gpu_name: str | None
    vram_gb: float | None
    compute_types: list[str]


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


def ensure_utf8_console() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")


def configure_logging(args: argparse.Namespace) -> None:
    if args.quiet:
        level = logging.WARNING
    elif args.verbose:
        level = logging.DEBUG
    else:
        level = logging.INFO

    logging.basicConfig(
        level=level,
        format="%(levelname)s: %(message)s",
        force=True,
        stream=sys.stdout,
    )


def handle_sigint(signum: int, frame: Any) -> None:
    raise KeyboardInterrupt


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Nhan dien bai hat thanh lyrics va timestamp bang Whisper tren CLI."
    )
    parser.add_argument(
        "audio",
        nargs="?",
        help="Duong dan file audio/video. Bo trong de hien menu chon file trong thu muc input.",
    )
    parser.add_argument(
        "--model",
        default="auto",
        help="Model Whisper: auto, tiny, base, small, medium, large-v3.",
    )
    parser.add_argument(
        "--language",
        default=None,
        help="Ma ngon ngu, vi du: vi, en, ko. Bo trong de tu nhan dien.",
    )
    parser.add_argument(
        "--task",
        choices=("transcribe", "translate"),
        default="transcribe",
        help="transcribe giu nguyen ngon ngu, translate dich sang tieng Anh.",
    )
    parser.add_argument(
        "--device",
        choices=("auto", "cuda", "cpu"),
        default="auto",
        help="Thiet bi chay model.",
    )
    parser.add_argument(
        "--beam-size",
        type=int,
        default=5,
        help="Beam size. Tang len neu muon uu tien do chinh xac.",
    )
    parser.add_argument(
        "--word-timestamps",
        action="store_true",
        help="Luu them timestamp cho tung tu vao file JSON va TXT.",
    )
    parser.add_argument(
        "--vad",
        action="store_true",
        help="Bat VAD. Chi nen thu khi audio co nhieu khoang lang/noise.",
    )
    parser.add_argument(
        "--output-dir",
        default="outputs",
        help="Thu muc luu file ket qua.",
    )
    parser.add_argument(
        "--download-root",
        default="models",
        help="Thu muc cache model Whisper.",
    )
    parser.add_argument(
        "--local-files-only",
        action="store_true",
        help="Chi dung model da tai san, khong tai them tu internet.",
    )
    parser.add_argument(
        "--force-large-v3",
        action="store_true",
        help="Cho phep co gang chay large-v3 tren GPU VRAM thap, du biet co the rat cham/treo.",
    )
    parser.add_argument(
        "--list-models",
        action="store_true",
        help="In danh sach model va thoat.",
    )
    verbosity_group = parser.add_mutually_exclusive_group()
    verbosity_group.add_argument(
        "--verbose",
        action="store_true",
        help="Bat log chi tiet hon.",
    )
    verbosity_group.add_argument(
        "--quiet",
        action="store_true",
        help="Giam bot log khong can thiet.",
    )
    return parser.parse_args()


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


def build_runtime_config(device_choice: str) -> RuntimeConfig:
    gpu_name, vram_gb = detect_gpu()
    cuda_count = detect_cuda_device_count()
    cuda_available = cuda_count > 0

    if device_choice == "cuda" and not cuda_available:
        raise RuntimeError("Ban da chon CUDA nhung may hien tai khong thay GPU CUDA.")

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


def list_supported_models() -> list[str]:
    return ["auto"] + [profile["name"] for profile in MODEL_PROFILES]


def print_model_table(runtime: RuntimeConfig) -> None:
    recommended = recommend_model(runtime)
    print("\nDanh sach model Whisper co san trong CLI:")
    for index, profile in enumerate(MODEL_PROFILES, start=1):
        mark = " <-- goi y" if profile["name"] == recommended else ""
        min_vram = profile["min_vram_gb"]
        print(
            f"  {index}. {profile['name']:<8} | VRAM toi thieu ~{min_vram} GB | "
            f"{profile['label']}{mark}"
        )
    print("  0. auto     | Chon model phu hop theo GPU/VRAM")


def prompt_choice(prompt: str, valid_choices: set[str]) -> str:
    while True:
        value = input(prompt).strip()
        if value in valid_choices:
            return value
        print(f"Lua chon khong hop le. Cac gia tri hop le: {', '.join(sorted(valid_choices))}")


def find_audio_files(root: Path) -> list[Path]:
    if not root.exists():
        return []
    files = [
        path
        for path in root.iterdir()
        if path.is_file() and path.suffix.lower() in AUDIO_EXTENSIONS
    ]
    return sorted(files, key=lambda path: path.name.lower())


def get_input_dir() -> Path:
    return (Path.cwd() / INPUT_DIR_NAME).resolve()


def resolve_audio_path(audio_arg: str) -> Path:
    candidate = Path(audio_arg).expanduser()
    search_paths = [candidate]
    if not candidate.is_absolute():
        search_paths.append(get_input_dir() / candidate)

    for path in search_paths:
        resolved = path.resolve()
        if resolved.exists():
            return resolved

    raise FileNotFoundError(
        f"Khong tim thay file audio: {audio_arg}. "
        f"Hay dat file vao thu muc '{INPUT_DIR_NAME}' hoac truyen duong dan day du."
    )


def choose_audio_file(args: argparse.Namespace) -> Path:
    if args.audio:
        return resolve_audio_path(args.audio)

    input_dir = get_input_dir()
    candidates = find_audio_files(input_dir)
    if not candidates:
        raise FileNotFoundError(
            "Khong tim thay file audio nao trong thu muc input. "
            "Hay dat file vao thu muc 'input' hoac truyen duong dan file vao tham so dau vao."
        )

    print(f"\nChon file audio/video can nhan dien trong thu muc {input_dir}:")
    for index, path in enumerate(candidates, start=1):
        size_mb = path.stat().st_size / (1024 * 1024)
        print(f"  {index}. {path.name} ({size_mb:.1f} MB)")

    selected = prompt_choice(
        f"Nhap so tu 1 den {len(candidates)}: ",
        {str(i) for i in range(1, len(candidates) + 1)},
    )
    return candidates[int(selected) - 1].resolve()


def choose_model(args: argparse.Namespace, runtime: RuntimeConfig) -> str:
    supported = set(list_supported_models())
    if args.model not in supported:
        raise ValueError(
            f"Model '{args.model}' khong duoc ho tro. Dung mot trong: {', '.join(sorted(supported))}"
        )

    if args.model != "auto":
        return args.model

    print_model_table(runtime)
    print(
        f"\nGPU hien tai: {runtime.device_label}"
        + (f" | VRAM ~{runtime.vram_gb} GB" if runtime.vram_gb else "")
    )
    manual_choices = {str(i) for i in range(1, len(MODEL_PROFILES) + 1)}
    selected = prompt_choice(
        f"Chon model (0 de auto, 1-{len(MODEL_PROFILES)} de chon tay): ",
        {"0", *manual_choices},
    )

    if selected == "0":
        return recommend_model(runtime)

    return MODEL_PROFILES[int(selected) - 1]["name"]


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


def create_model(
    model_name: str,
    runtime: RuntimeConfig,
    download_root: Path,
    local_files_only: bool,
) -> tuple[WhisperModel, str]:
    errors: list[str] = []
    for compute_type in build_compute_type_order(runtime, model_name):
        try:
            model = WhisperModel(
                model_name,
                device=runtime.device,
                compute_type=compute_type,
                download_root=str(download_root),
                local_files_only=local_files_only,
            )
            return model, compute_type
        except Exception as exc:
            errors.append(f"{compute_type}: {exc}")

    joined_errors = "\n".join(errors)
    raise RuntimeError(
        "Khong the khoi tao WhisperModel voi cac compute type da thu:\n"
        f"{joined_errors}"
    )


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


def should_run_audio_segment_detection(model_name: str, segments: list[dict[str, Any]]) -> bool:
    if not segments:
        return False

    eligible_segments = sum(
        1
        for item in segments
        if (item["end"] - item["start"]) >= SEGMENT_LANGUAGE_MIN_AUDIO_DURATION
    )
    if eligible_segments == 0:
        return False

    if model_name == "large-v3":
        return eligible_segments <= 10

    return eligible_segments <= 24


def audio_duration_seconds(audio_path: Path) -> float | None:
    try:
        with av.open(str(audio_path)) as container:
            if container.duration is None:
                return None
            return float(container.duration / 1_000_000)
    except Exception:
        return None


def transcribe_audio(
    model: WhisperModel,
    model_name: str,
    audio_path: Path,
    args: argparse.Namespace,
) -> tuple[list[dict[str, Any]], Any]:
    use_multilingual = args.language is None and args.task == "transcribe"
    segments, info = model.transcribe(
        str(audio_path),
        language=args.language,
        task=args.task,
        beam_size=args.beam_size,
        word_timestamps=args.word_timestamps,
        vad_filter=args.vad,
        multilingual=use_multilingual,
        language_detection_segments=2 if use_multilingual else 1,
    )

    results: list[dict[str, Any]] = []
    with ProgressHeartbeat("transcribe lyrics"):
        for index, segment in enumerate(segments, start=1):
            segment_text = clean_text(getattr(segment, "text", ""))
            item: dict[str, Any] = {
                "index": index,
                "start": float(getattr(segment, "start", 0.0)),
                "end": float(getattr(segment, "end", 0.0)),
                "text": segment_text,
            }
            words = getattr(segment, "words", None)
            if args.word_timestamps and words:
                item["words"] = [
                    {
                        "word": clean_text(getattr(word, "word", "")),
                        "start": float(getattr(word, "start", 0.0)),
                        "end": float(getattr(word, "end", 0.0)),
                        "probability": float(getattr(word, "probability", 0.0)),
                    }
                    for word in words
                    if clean_text(getattr(word, "word", ""))
                ]
            results.append(item)

    attach_segment_languages(
        model=model,
        model_name=model_name,
        audio_path=audio_path,
        args=args,
        info=info,
        segments=results,
    )
    return results, info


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


def build_audio_clip(audio: Any, start: float, end: float) -> Any | None:
    clip_start = max(0.0, start - SEGMENT_LANGUAGE_PAD_SECONDS)
    clip_end = min(end + SEGMENT_LANGUAGE_PAD_SECONDS, start + SEGMENT_LANGUAGE_MAX_WINDOW)
    start_sample = int(clip_start * SAMPLE_RATE)
    end_sample = int(clip_end * SAMPLE_RATE)
    if end_sample <= start_sample:
        return None
    clip = audio[start_sample:end_sample]
    if len(clip) < int(SEGMENT_LANGUAGE_MIN_DURATION * SAMPLE_RATE):
        return None
    return clip


def detect_segment_language(
    model: WhisperModel,
    audio_clip: Any | None,
    text: str,
    fallback_language: str | None,
) -> tuple[str | None, float | None]:
    script_language = detect_script_language(text)
    if script_language:
        return script_language, 1.0

    if audio_clip is not None:
        try:
            language, probability, _ = model.detect_language(
                audio=audio_clip,
                language_detection_segments=1,
                language_detection_threshold=0.0,
            )
            if probability >= SEGMENT_LANGUAGE_MIN_PROBABILITY:
                return language, probability
        except Exception:
            pass

    if fallback_language:
        return fallback_language, None

    return None, None


def attach_segment_languages(
    model: WhisperModel,
    model_name: str,
    audio_path: Path,
    args: argparse.Namespace,
    info: Any,
    segments: list[dict[str, Any]],
) -> None:
    fallback_language = args.language or getattr(info, "language", None)
    if not segments:
        return

    if args.task != "transcribe":
        for item in segments:
            if fallback_language:
                item["language"] = fallback_language
        return

    audio = None
    should_run_segment_detection = (
        args.language is None and should_run_audio_segment_detection(model_name, segments)
    )
    if should_run_segment_detection:
        logger.info("Dang bo sung ngon ngu cho tung segment...")
        try:
            with ProgressHeartbeat("phan tich ngon ngu tung segment", interval_seconds=10):
                audio = decode_audio(str(audio_path), sampling_rate=SAMPLE_RATE)

                previous_language = fallback_language
                for item in segments:
                    language: str | None = None
                    probability: float | None = None

                    script_language = detect_script_language(item["text"])
                    if script_language:
                        language = script_language
                        probability = 1.0
                    else:
                        audio_clip = (
                            build_audio_clip(audio, item["start"], item["end"])
                            if audio is not None
                            else None
                        )
                        language, probability = detect_segment_language(
                            model=model,
                            audio_clip=audio_clip,
                            text=item["text"],
                            fallback_language=previous_language or fallback_language,
                        )

                    if language:
                        item["language"] = language
                        previous_language = language
                    if probability is not None:
                        item["language_probability"] = probability
            return
        except Exception as exc:
            logger.warning(
                "Bo qua phan tich ngon ngu tung segment, su dung fallback language: %s",
                exc,
            )
            logger.debug("Chi tiet loi khi phan tich ngon ngu tung segment", exc_info=True)
            audio = None

    previous_language = fallback_language
    for item in segments:
        script_language = detect_script_language(item["text"])
        language = script_language or previous_language or fallback_language
        probability = 1.0 if script_language else None
        if language:
            item["language"] = language
            previous_language = language
        if probability is not None:
            item["language_probability"] = probability


def write_txt(output_stem: Path, segments: list[dict[str, Any]], include_words: bool) -> Path:
    lines: list[str] = []
    for item in segments:
        lines.append(
            f"[{format_seconds(item['start'])} --> {format_seconds(item['end'])}] {item['text']}"
        )
        if include_words and item.get("words"):
            for word in item["words"]:
                lines.append(
                    f"    - {format_seconds(word['start'])} --> "
                    f"{format_seconds(word['end'])}: {word['word']}"
                )
        lines.append("")

    txt_path = build_output_path(output_stem, ".lyrics.txt")
    txt_path.write_text("\n".join(lines).strip() + "\n", encoding="utf-8")
    return txt_path


def write_srt(output_stem: Path, segments: list[dict[str, Any]]) -> Path:
    blocks: list[str] = []
    for item in segments:
        blocks.append(
            "\n".join(
                [
                    str(item["index"]),
                    f"{format_srt_timestamp(item['start'])} --> {format_srt_timestamp(item['end'])}",
                    item["text"],
                ]
            )
        )
    srt_path = build_output_path(output_stem, ".srt")
    srt_path.write_text("\n\n".join(blocks).strip() + "\n", encoding="utf-8")
    return srt_path


def build_json_payload(
    audio_path: Path,
    runtime: RuntimeConfig,
    model_name: str,
    compute_type: str,
    info: Any,
    segments: list[dict[str, Any]],
) -> dict[str, Any]:
    duration = audio_duration_seconds(audio_path)
    info_duration = getattr(info, "duration", None)
    if duration is None and info_duration is not None:
        duration = float(info_duration)

    return {
        "audio_file": str(audio_path),
        "model": model_name,
        "device": runtime.device,
        "device_label": runtime.device_label,
        "gpu_name": runtime.gpu_name,
        "vram_gb": runtime.vram_gb,
        "compute_type": compute_type,
        "language": getattr(info, "language", None),
        "language_probability": getattr(info, "language_probability", None),
        "all_language_probs": getattr(info, "all_language_probs", None),
        "duration_seconds": duration,
        "segment_count": len(segments),
        "segments": segments,
    }


def write_json(output_stem: Path, payload: dict[str, Any]) -> Path:
    json_path = build_output_path(output_stem, ".json")
    json_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return json_path


def print_summary(
    audio_path: Path,
    runtime: RuntimeConfig,
    model_name: str,
    compute_type: str,
    info: Any,
    segments: list[dict[str, Any]],
) -> None:
    detected_language = getattr(info, "language", "unknown")
    probability = getattr(info, "language_probability", 0.0) or 0.0
    segment_languages = sorted({item["language"] for item in segments if item.get("language")})
    print("\nThong tin xu ly:")
    print(f"  File       : {audio_path.name}")
    print(f"  Model      : {model_name}")
    print(f"  Thiet bi   : {runtime.device_label}")
    print(f"  Compute    : {compute_type}")
    print(f"  Ngon ngu   : {detected_language} ({probability:.2%})")
    print(f"  So doan    : {len(segments)}")
    if segment_languages:
        print(f"  Segment ng.: {', '.join(segment_languages)}")


def print_preview(segments: list[dict[str, Any]], preview_count: int = 12) -> None:
    print("\nLyric preview:")
    if not segments:
        print("  Khong co doan lyric nao duoc tao.")
        return

    for item in segments[:preview_count]:
        print(
            f"  [{format_seconds(item['start'])} --> {format_seconds(item['end'])}] {item['text']}"
        )

    remaining = len(segments) - preview_count
    if remaining > 0:
        print(f"  ... va con {remaining} doan nua trong file output.")


def main() -> int:
    ensure_utf8_console()
    args = parse_arguments()
    configure_logging(args)
    signal.signal(signal.SIGINT, handle_sigint)
    get_input_dir().mkdir(parents=True, exist_ok=True)

    runtime = build_runtime_config(args.device)
    if args.list_models:
        print_model_table(runtime)
        return 0

    audio_path = choose_audio_file(args)
    requested_model = choose_model(args, runtime)
    model_name = resolve_model_name(requested_model, runtime, args.force_large_v3)
    output_dir = Path(args.output_dir).expanduser().resolve()
    download_root = Path(args.download_root).expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    download_root.mkdir(parents=True, exist_ok=True)

    if model_name == "large-v3" and runtime.device == "cuda" and (runtime.vram_gb or 0) < LARGE_V3_SAFE_VRAM_GB:
        logger.warning(
            "Luu y: large-v3 tren GPU VRAM thap uu tien do chinh xac nhung co the cham ro ret."
        )
        logger.warning(
            "Neu muon toc do thuc te tot hon cho bai 3-5 phut, medium thuong hop ly hon."
        )

    logger.info("Dang khoi tao model Whisper...")
    with ProgressHeartbeat("khoi tao model", interval_seconds=10):
        model, compute_type = create_model(
            model_name=model_name,
            runtime=runtime,
            download_root=download_root,
            local_files_only=args.local_files_only,
        )

    logger.info("Dang nhan dien lyrics, vui long doi...")
    segments, info = transcribe_audio(model, model_name, audio_path, args)

    output_stem = make_output_stem(audio_path, output_dir)
    txt_path = write_txt(output_stem, segments, args.word_timestamps)
    srt_path = write_srt(output_stem, segments)
    json_path = write_json(
        output_stem,
        build_json_payload(
            audio_path=audio_path,
            runtime=runtime,
            model_name=model_name,
            compute_type=compute_type,
            info=info,
            segments=segments,
        ),
    )

    print_summary(audio_path, runtime, model_name, compute_type, info, segments)
    print_preview(segments)

    print("\nDa luu ket qua:")
    print(f"  TXT  : {txt_path}")
    print(f"  SRT  : {srt_path}")
    print(f"  JSON : {json_path}")
    return 0


if __name__ == "__main__":
    exit_code = 0
    try:
        exit_code = main()
    except KeyboardInterrupt:
        print("\nDa dung theo yeu cau nguoi dung.")
        exit_code = 130
    except Exception as exc:
        logger.exception("Loi khong mong muon: %s", exc)
        exit_code = 1
    finally:
        logging.shutdown()

    sys.exit(exit_code)
