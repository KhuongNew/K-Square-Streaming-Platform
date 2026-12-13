from __future__ import annotations

import argparse
import logging
import re
from pathlib import Path
from typing import Any, Callable, Optional

from ai_lyric_system.core.utils import (
    ProgressHeartbeat,
    clean_text,
    detect_script_language,
)


logger = logging.getLogger(__name__)


SAMPLE_RATE = 16_000
SEGMENT_LANGUAGE_MIN_DURATION = 0.8
SEGMENT_LANGUAGE_PAD_SECONDS = 0.25
SEGMENT_LANGUAGE_MAX_WINDOW = 12.0
SEGMENT_LANGUAGE_MIN_PROBABILITY = 0.55
SEGMENT_LANGUAGE_MIN_AUDIO_DURATION = 2.0


class LyricTranscriber:
    def __init__(
        self,
        model_name: str,
        device: str,
        compute_type: str,
        *,
        download_root: Path | None = None,
        local_files_only: bool = False,
    ) -> None:
        self.model_name = model_name
        self.device = device
        self.compute_type = compute_type
        self.download_root = download_root
        self.local_files_only = local_files_only
        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise RuntimeError(
                "Local faster-whisper is not installed; use Kaggle/Colab Remote Session API "
                "or install requirements-local-gpu.txt"
            ) from exc
        self.model = WhisperModel(
            model_name,
            device=device,
            compute_type=compute_type,
            download_root=str(download_root) if download_root is not None else None,
            local_files_only=local_files_only,
        )

    def transcribe(
        self,
        audio_path: Path,
        args: argparse.Namespace,
        segment_callback: Optional[Callable[[dict[str, Any]], None]] = None,
    ) -> tuple[list[dict[str, Any]], Any]:
        use_multilingual = args.language is None and args.task == "transcribe"
        initial_prompt = "Accurate song lyrics without repetition."
        vad_enabled = bool(getattr(args, "vad", False))
        vad_min_silence_duration_ms = int(getattr(args, "vad_min_silence_duration_ms", 5000))
        vad_speech_pad_ms = int(getattr(args, "vad_speech_pad_ms", 1100))
        vad_threshold = float(getattr(args, "vad_threshold", 0.22))
        vad_retry_start_threshold = float(
            getattr(
                args,
                "vad_retry_start_threshold_seconds",
                getattr(args, "vad_retry_start_threshold", 20.0),
            )
        )
        prompt_bleed_pattern = re.compile(
            rf"^\s*{re.escape(initial_prompt.rstrip('.'))}\.?(?:\s+|$)",
            re.IGNORECASE,
        )

        def strip_prompt_bleed_through(text: str) -> str:
            cleaned = clean_text(text)
            return clean_text(prompt_bleed_pattern.sub("", cleaned, count=1))

        def normalize_segment_text(text: str) -> str:
            cleaned = strip_prompt_bleed_through(text)
            normalized = "".join(char.casefold() if char.isalnum() else " " for char in cleaned)
            return " ".join(normalized.split())

        prompt_text_key = normalize_segment_text(initial_prompt)

        def is_valid_segment(segment_text: str) -> bool:
            if not segment_text:
                return False

            normalized_text = normalize_segment_text(segment_text)
            if not normalized_text:
                return False

            return normalized_text != prompt_text_key

        def should_retry_without_vad(
            first_valid_start: float | None,
            *,
            current_vad_enabled: bool,
            retry_allowed: bool,
        ) -> bool:
            if not current_vad_enabled or not retry_allowed or first_valid_start is None:
                return False

            return first_valid_start > vad_retry_start_threshold

        def transcribe_once(
            *,
            current_vad_enabled: bool,
            retry_allowed: bool,
        ) -> tuple[list[dict[str, Any]], Any, float | None, bool]:
            segments, info = self.model.transcribe(
                str(audio_path),
                language=args.language,
                task=args.task,
                beam_size=args.beam_size,
                word_timestamps=args.word_timestamps,
                condition_on_previous_text=False,
                initial_prompt=initial_prompt,
                vad_filter=current_vad_enabled,
                vad_parameters=dict(
                    min_silence_duration_ms=vad_min_silence_duration_ms,
                    speech_pad_ms=vad_speech_pad_ms,
                    threshold=vad_threshold,
                ) if current_vad_enabled else None,
                multilingual=use_multilingual,
                language_detection_segments=2 if use_multilingual else 1,
            )

            results: list[dict[str, Any]] = []
            first_valid_start: float | None = None
            previous_text_key: str | None = None
            previous_end = 0.0

            with ProgressHeartbeat("transcribe lyrics"):
                for segment in segments:
                    segment_text = strip_prompt_bleed_through(getattr(segment, "text", ""))
                    if not is_valid_segment(segment_text):
                        continue

                    text_key = normalize_segment_text(segment_text)
                    start = float(getattr(segment, "start", 0.0))
                    end = float(getattr(segment, "end", 0.0))

                    if first_valid_start is None:
                        first_valid_start = start
                        if should_retry_without_vad(
                            first_valid_start,
                            current_vad_enabled=current_vad_enabled,
                            retry_allowed=retry_allowed,
                        ):
                            return [], info, first_valid_start, True

                    if previous_text_key == text_key and start <= previous_end + 0.35:
                        logger.debug(
                            "Skipping duplicate transcription segment at %.2fs: %s",
                            start,
                            segment_text,
                        )
                        continue

                    segment_data = {
                        "start": start,
                        "end": end,
                        "text": segment_text,
                    }
                    # Realtime side-effect only, final transcribe output stays unchanged.
                    if segment_callback:
                        segment_callback(segment_data)

                    item: dict[str, Any] = {
                        "index": len(results) + 1,
                        "start": start,
                        "end": end,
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
                    previous_text_key = text_key
                    previous_end = end

            return results, info, first_valid_start, False

        results, info, first_valid_start, should_retry = transcribe_once(
            current_vad_enabled=vad_enabled,
            retry_allowed=vad_enabled,
        )
        if should_retry:
            logger.warning(
                "VAD may have removed early vocals (first segment starts at %.1fs). "
                "Retrying transcription with VAD disabled.",
                first_valid_start,
            )
            results, info, _, _ = transcribe_once(
                current_vad_enabled=False,
                retry_allowed=False,
            )

        self._attach_segment_languages(audio_path=audio_path, args=args, info=info, segments=results)
        return results, info

    def _should_run_audio_segment_detection(self, segments: list[dict[str, Any]]) -> bool:
        if not segments:
            return False

        eligible_segments = sum(
            1
            for item in segments
            if (item["end"] - item["start"]) >= SEGMENT_LANGUAGE_MIN_AUDIO_DURATION
        )
        if eligible_segments == 0:
            return False

        if self.model_name == "large-v3":
            return eligible_segments <= 10

        return eligible_segments <= 24

    def _build_audio_clip(self, audio: Any, start: float, end: float) -> Any | None:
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

    def _detect_segment_language(
        self,
        audio_clip: Any | None,
        text: str,
        fallback_language: str | None,
    ) -> tuple[str | None, float | None]:
        script_language = detect_script_language(text)
        if script_language:
            return script_language, 1.0

        if audio_clip is not None:
            try:
                language, probability, _ = self.model.detect_language(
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

    def _attach_segment_languages(
        self,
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
            args.language is None and self._should_run_audio_segment_detection(segments)
        )
        if should_run_segment_detection:
            logger.info("Dang bo sung ngon ngu cho tung segment...")
            try:
                with ProgressHeartbeat("phan tich ngon ngu tung segment", interval_seconds=10):
                    from faster_whisper.audio import decode_audio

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
                                self._build_audio_clip(audio, item["start"], item["end"])
                                if audio is not None
                                else None
                            )
                            language, probability = self._detect_segment_language(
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
