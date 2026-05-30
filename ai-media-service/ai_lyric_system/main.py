from __future__ import annotations

import argparse
import json
import logging
import os
import signal
import sys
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

from tqdm import tqdm

from ai_lyric_system.ai_models.whisper_engine import LyricTranscriber
from ai_lyric_system.core.paths import resolve_service_path
from ai_lyric_system.core.utils import (
    ProgressHeartbeat,
    build_output_path,
    clean_text,
    format_seconds,
    format_srt_timestamp,
    make_output_stem,
)
from ai_lyric_system.database.hasher import generate_audio_hash, generate_config_hash
from ai_lyric_system.database.local_cache import get_cached_lyrics, save_to_cache
from ai_lyric_system.hardware.device_manager import (
    LARGE_V3_SAFE_VRAM_GB,
    MODEL_PROFILES,
    RuntimeConfig,
    build_compute_type_order,
    build_runtime_config,
    recommend_model,
    resolve_model_name,
)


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
    return resolve_service_path(INPUT_DIR_NAME)


def resolve_audio_path(audio_arg: str) -> Path:
    candidate = Path(audio_arg).expanduser()
    input_dir = get_input_dir()
    search_paths = [candidate]
    if not candidate.is_absolute():
        search_paths.append(input_dir / candidate)

    for path in search_paths:
        resolved = path.resolve()
        if resolved.exists():
            return resolved

    raise FileNotFoundError(
        f"Khong tim thay file audio: {audio_arg}. "
        f"Hay dat file vao thu muc {input_dir} hoac truyen duong dan day du."
    )


def choose_audio_file(args: argparse.Namespace) -> Path:
    if args.audio:
        return resolve_audio_path(args.audio)

    input_dir = get_input_dir()
    candidates = find_audio_files(input_dir)
    if not candidates:
        raise FileNotFoundError(
            f"Khong tim thay file audio nao trong thu muc {input_dir}. "
            "Hay dat file vao thu muc nay hoac truyen duong dan file vao tham so dau vao."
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


def create_transcriber(
    model_name: str,
    runtime: RuntimeConfig,
    download_root: Path,
    local_files_only: bool,
) -> tuple[LyricTranscriber, str]:
    errors: list[str] = []
    for compute_type in build_compute_type_order(runtime, model_name):
        try:
            transcriber = LyricTranscriber(
                model_name=model_name,
                device=runtime.device,
                compute_type=compute_type,
                download_root=download_root,
                local_files_only=local_files_only,
            )
            return transcriber, compute_type
        except Exception as exc:
            errors.append(f"{compute_type}: {exc}")

    joined_errors = "\n".join(errors)
    raise RuntimeError(
        "Khong the khoi tao WhisperModel voi cac compute type da thu:\n"
        f"{joined_errors}"
    )


def audio_duration_seconds(audio_path: Path) -> float | None:
    try:
        with av.open(str(audio_path)) as container:
            if container.duration is None:
                return None
            return float(container.duration / 1_000_000)
    except Exception:
        return None


def build_json_payload(
    audio_path: Path,
    audio_hash: str,
    cache_key: str,
    config_hash: str,
    runtime: RuntimeConfig,
    model_name: str,
    task: str,
    word_timestamps: bool,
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
        "audio_hash": audio_hash,
        "cache_key": cache_key,
        "config_hash": config_hash,
        "model": model_name,
        "task": task,
        "word_timestamps": word_timestamps,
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


def normalize_cached_payload(
    cached_payload: dict[str, Any],
    audio_path: Path,
    audio_hash: str,
    cache_key: str,
    config_hash: str,
) -> dict[str, Any]:
    payload = dict(cached_payload)
    payload["audio_file"] = str(audio_path)
    payload["audio_hash"] = audio_hash
    payload["cache_key"] = cache_key
    payload["config_hash"] = config_hash
    return payload


def build_cache_key(
    audio_hash: str,
    *,
    model_name: str,
    task: str,
    language: str | None,
    beam_size: int,
    word_timestamps: bool,
    vad: bool,
) -> tuple[str, str]:
    config = {
        "model": model_name,
        "task": task,
        "language": language,
        "beam_size": beam_size,
        "word_timestamps": word_timestamps,
        "vad": vad,
    }
    config_hash = generate_config_hash(config)
    return f"{audio_hash}_{config_hash}", config_hash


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


def write_json(output_stem: Path, payload: dict[str, Any]) -> Path:
    json_path = build_output_path(output_stem, ".json")
    json_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return json_path


def print_summary(audio_path: Path, payload: dict[str, Any]) -> None:
    detected_language = payload.get("language") or "unknown"
    probability = float(payload.get("language_probability") or 0.0)
    segments = payload.get("segments", [])
    segment_languages = sorted(
        {item["language"] for item in segments if isinstance(item, dict) and item.get("language")}
    )
    print("\nThong tin xu ly:")
    print(f"  File       : {audio_path.name}")
    print(f"  Model      : {payload.get('model', 'unknown')}")
    print(f"  Thiet bi   : {payload.get('device_label', 'unknown')}")
    print(f"  Compute    : {payload.get('compute_type', 'unknown')}")
    print(f"  Ngon ngu   : {detected_language} ({probability:.2%})")
    print(f"  So doan    : {payload.get('segment_count', len(segments))}")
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


def export_payload(
    audio_path: Path,
    output_dir: Path,
    payload: dict[str, Any],
    include_words: bool,
) -> tuple[Path, Path, Path]:
    segments = payload.get("segments", [])
    output_stem = make_output_stem(audio_path, output_dir)
    txt_path = write_txt(output_stem, segments, include_words)
    srt_path = write_srt(output_stem, segments)
    json_path = write_json(output_stem, payload)
    return txt_path, srt_path, json_path


def main() -> int:
    ensure_utf8_console()
    args = parse_arguments()
    configure_logging(args)
    signal.signal(signal.SIGINT, handle_sigint)
    get_input_dir().mkdir(parents=True, exist_ok=True)

    if args.list_models:
        runtime = build_runtime_config(args.device)
        print_model_table(runtime)
        return 0

    audio_path = choose_audio_file(args)
    output_dir = resolve_service_path(args.output_dir)
    download_root = resolve_service_path(args.download_root)
    output_dir.mkdir(parents=True, exist_ok=True)
    download_root.mkdir(parents=True, exist_ok=True)

    logger.info("Dang tao hash MD5 cho file audio...")
    audio_hash = generate_audio_hash(audio_path)
    logger.info("  -> Audio hash: %s", audio_hash)

    runtime = build_runtime_config(args.device)
    requested_model = choose_model(args, runtime)
    model_name = resolve_model_name(requested_model, runtime, args.force_large_v3)
    cache_key, config_hash = build_cache_key(
        audio_hash,
        model_name=model_name,
        task=args.task,
        language=args.language,
        beam_size=args.beam_size,
        word_timestamps=args.word_timestamps,
        vad=args.vad,
    )
    logger.info("  -> Cache key: %s", cache_key)

    cached_payload = get_cached_lyrics(cache_key)
    if cached_payload is not None:
        logger.info("Lay ket qua tu Cache")
        payload = normalize_cached_payload(
            cached_payload,
            audio_path,
            audio_hash,
            cache_key,
            config_hash,
        )
        txt_path, srt_path, json_path = export_payload(
            audio_path=audio_path,
            output_dir=output_dir,
            payload=payload,
            include_words=args.word_timestamps,
        )
        print_summary(audio_path, payload)
        print_preview(payload.get("segments", []))
        print("\nDa luu ket qua:")
        print(f"  TXT  : {txt_path}")
        print(f"  SRT  : {srt_path}")
        print(f"  JSON : {json_path}")
        return 0

    logger.info("Khong tim thay cache, se bat dau xu ly AI.")

    if (
        model_name == "large-v3"
        and runtime.device == "cuda"
        and (runtime.vram_gb or 0) < LARGE_V3_SAFE_VRAM_GB
    ):
        logger.warning(
            "Luu y: large-v3 tren GPU VRAM thap uu tien do chinh xac nhung co the cham ro ret."
        )
        logger.warning(
            "Neu muon toc do thuc te tot hon cho bai 3-5 phut, medium thuong hop ly hon."
        )

    logger.info("Dang khoi tao model Whisper...")
    with ProgressHeartbeat("khoi tao model", interval_seconds=10):
        transcriber, compute_type = create_transcriber(
            model_name=model_name,
            runtime=runtime,
            download_root=download_root,
            local_files_only=args.local_files_only,
        )

    logger.info("Dang nhan dien lyrics, vui long doi...")
    segments, info = transcriber.transcribe(audio_path, args)
    payload = build_json_payload(
        audio_path=audio_path,
        audio_hash=audio_hash,
        cache_key=cache_key,
        config_hash=config_hash,
        runtime=runtime,
        model_name=model_name,
        task=args.task,
        word_timestamps=args.word_timestamps,
        compute_type=compute_type,
        info=info,
        segments=segments,
    )
    save_to_cache(cache_key, audio_hash, config_hash, payload)
    logger.info("Da luu ket qua vao SQLite cache.")

    txt_path, srt_path, json_path = export_payload(
        audio_path=audio_path,
        output_dir=output_dir,
        payload=payload,
        include_words=args.word_timestamps,
    )
    print_summary(audio_path, payload)
    print_preview(segments)

    print("\nDa luu ket qua:")
    print(f"  TXT  : {txt_path}")
    print(f"  SRT  : {srt_path}")
    print(f"  JSON : {json_path}")
    return 0


def run_cli() -> int:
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

    return exit_code


if __name__ == "__main__":
    sys.exit(run_cli())
