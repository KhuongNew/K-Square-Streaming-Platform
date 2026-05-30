from __future__ import annotations

import argparse
import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

SCRIPTS_ROOT = SERVICE_ROOT / "scripts"
if str(SCRIPTS_ROOT) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_ROOT))

import manual_whisper_input_diagnostic as diagnostic  # noqa: E402


def make_audio(tmp_path: Path, name: str) -> Path:
    audio_path = tmp_path / name
    audio_path.write_bytes(b"fake audio")
    return audio_path


def make_args(tmp_path: Path, **overrides) -> argparse.Namespace:
    raw_path = make_audio(tmp_path, "raw.mp3")
    values = {
        "raw_audio_path": str(raw_path),
        "vocals_audio_path": None,
        "lyrics_text": None,
        "lyrics_file": None,
        "model": "tiny",
        "language": None,
        "device": "cpu",
        "compute_type": None,
        "preview_words": 20,
    }
    values.update(overrides)
    return argparse.Namespace(**values)


def engine_builder_for(outputs_by_name: dict[str, list[dict] | Exception]):
    def build_engine(**kwargs):
        def engine(audio_path: Path, context):
            value = outputs_by_name.get(audio_path.name)
            if isinstance(value, Exception):
                raise value
            return value or []

        return engine

    return build_engine


def word_segments(words: list[tuple[str, float, float]]) -> list[dict]:
    return [
        {
            "words": [
                {"word": word, "start": start, "end": end, "probability": 0.9}
                for word, start, end in words
            ]
        }
    ]


def test_fake_raw_better_than_vocals_recommends_raw_with_lyrics(tmp_path: Path) -> None:
    vocals_path = make_audio(tmp_path, "vocals.wav")
    args = make_args(
        tmp_path,
        vocals_audio_path=str(vocals_path),
        lyrics_text="hello world\nsing again",
    )
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments(
                    [
                        ("hello", 0.0, 0.3),
                        ("world", 0.3, 0.8),
                        ("sing", 1.0, 1.3),
                        ("again", 1.3, 1.7),
                    ]
                ),
                "vocals.wav": word_segments(
                    [("unrelated", 0.0, 0.5), ("words", 0.5, 1.0)]
                ),
            }
        ),
    )

    assert exit_code == 0
    assert "used_alignment: True" in report
    assert "recommendation: use_raw" in report


def test_fake_vocals_better_than_raw_recommends_demucs_vocals_with_lyrics(
    tmp_path: Path,
) -> None:
    vocals_path = make_audio(tmp_path, "vocals.wav")
    args = make_args(
        tmp_path,
        vocals_audio_path=str(vocals_path),
        lyrics_text="hello world\nsing again",
    )
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments([("noise", 0.0, 0.5), ("words", 0.5, 1.0)]),
                "vocals.wav": word_segments(
                    [
                        ("hello", 0.0, 0.3),
                        ("world", 0.3, 0.8),
                        ("sing", 1.0, 1.3),
                        ("again", 1.3, 1.7),
                    ]
                ),
            }
        ),
    )

    assert exit_code == 0
    assert "recommendation: use_demucs_vocals" in report


def test_missing_vocals_path_runs_raw_only(tmp_path: Path) -> None:
    args = make_args(tmp_path)
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {"raw.mp3": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)])}
        ),
    )

    assert exit_code == 0
    assert "recommendation: use_raw" in report
    assert "no comparison candidate was available" in report
    assert "candidate_name: demucs_vocals" not in report


def test_no_lyrics_uses_conservative_heuristic_comparison(tmp_path: Path) -> None:
    vocals_path = make_audio(tmp_path, "vocals.wav")
    args = make_args(tmp_path, vocals_audio_path=str(vocals_path))
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
                "vocals.wav": word_segments([("hello", 0.0, 0.4), ("again", 0.4, 0.8)]),
            }
        ),
    )

    assert exit_code == 0
    assert "used_alignment: False" in report
    assert "recommendation: inconclusive_manual_review" in report


def test_engine_failure_for_one_candidate_does_not_crash(tmp_path: Path) -> None:
    vocals_path = make_audio(tmp_path, "vocals.wav")
    args = make_args(tmp_path, vocals_audio_path=str(vocals_path))
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
                "vocals.wav": RuntimeError("engine failed"),
            }
        ),
    )

    assert exit_code == 0
    assert "candidate_name: demucs_vocals" in report
    assert "available: False" in report
    assert "Whisper timeline engine failed: engine failed" in report


def test_small_score_difference_is_inconclusive_with_lyrics(tmp_path: Path) -> None:
    vocals_path = make_audio(tmp_path, "vocals.wav")
    args = make_args(
        tmp_path,
        vocals_audio_path=str(vocals_path),
        lyrics_text="hello world",
    )
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
                "vocals.wav": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)]),
            }
        ),
    )

    assert exit_code == 0
    assert "recommendation: inconclusive_manual_review" in report


def test_lyrics_file_is_loaded_for_alignment(tmp_path: Path) -> None:
    lyrics_file = tmp_path / "lyrics.txt"
    lyrics_file.write_text("hello world", encoding="utf-8")
    args = make_args(tmp_path, lyrics_file=str(lyrics_file))
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {"raw.mp3": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)])}
        ),
    )

    assert exit_code == 0
    assert "used_alignment: True" in report
    assert "alignment_score: 1.0000" in report


def test_report_format_is_stable(tmp_path: Path) -> None:
    candidate = diagnostic.CandidateDiagnostic(
        candidate_name="raw",
        audio_path=tmp_path / "raw.mp3",
        available=True,
        has_word_timestamps=True,
        word_count=2,
        timeline_start=0.0,
        timeline_end=1.0,
        heuristic_score=0.7,
        alignment_score=0.9,
        low_confidence=False,
        warnings=[],
    )
    report = diagnostic.DiagnosticReport(
        candidates=[candidate],
        recommendation=diagnostic.RECOMMEND_USE_RAW,
        used_alignment=True,
        notes=["diagnostic only, not a production decision"],
    )

    formatted = diagnostic.format_report(report)

    assert formatted.splitlines()[:5] == [
        "Whisper input diagnostic",
        "diagnostic_only: true",
        "used_alignment: True",
        "recommendation: use_raw",
        "notes: diagnostic only, not a production decision",
    ]


def test_help_text_mentions_diagnostic_only_and_short_audio() -> None:
    help_text = diagnostic.build_parser().format_help()

    assert "Diagnostic only" in help_text
    assert "10-30 seconds" in help_text
