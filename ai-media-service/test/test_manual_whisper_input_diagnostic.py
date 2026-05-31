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
        "auto_vocals_path_from_raw": False,
        "lyrics_text": None,
        "lyrics_file": None,
        "model": "tiny",
        "language": None,
        "device": "cpu",
        "compute_type": None,
        "preview_words": 20,
        "profile": None,
    }
    values.update(overrides)
    return argparse.Namespace(**values)


def engine_builder_for(outputs_by_name: dict[str, list[dict] | Exception]):
    def build_engine(**kwargs):
        def engine(audio_path: Path, context):
            value = outputs_by_name.get(f"{audio_path.name}:{context.profile}")
            if value is None:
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
    assert "recommendation: use_raw:lyrics_vad_off" in report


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
    assert "recommendation: use_demucs_vocals:lyrics_vad_off" in report


def test_missing_vocals_path_runs_raw_only(tmp_path: Path) -> None:
    args = make_args(tmp_path)
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {"raw.mp3": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)])}
        ),
    )

    assert exit_code == 0
    assert "recommendation: use_raw:lyrics_vad_off" in report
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
        profile_name="lyrics_vad_off",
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
        recommendation="use_raw:lyrics_vad_off",
        decision=diagnostic.WhisperInputSelectionDecision(
            selected_input_source="raw",
            selected_profile="lyrics_vad_off",
            recommendation="use_raw",
            confidence="high",
            reason="better alignment score",
        ),
        used_alignment=True,
        notes=["diagnostic only, not a production decision"],
    )

    formatted = diagnostic.format_report(report)

    assert formatted.splitlines()[:5] == [
        "Whisper input diagnostic",
        "diagnostic_only: true",
        "used_alignment: True",
        "recommendation: use_raw:lyrics_vad_off",
        "decision_confidence: high",
    ]
    assert formatted.splitlines()[5:7] == [
        "decision_reason: better alignment score",
        "notes: diagnostic only, not a production decision",
    ]


def test_help_text_mentions_diagnostic_only_and_short_audio() -> None:
    help_text = diagnostic.build_parser().format_help()

    assert "Diagnostic only" in help_text
    assert "10-30 seconds" in help_text
    assert "--profile" in help_text


def test_diagnostic_passes_selected_profile_config_to_fake_engine(tmp_path: Path) -> None:
    seen_profiles = []
    seen_configs = []

    def build_engine(**kwargs):
        def engine(audio_path: Path, context):
            seen_profiles.append(context.profile)
            seen_configs.append(context.profile_config)
            return word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)])

        return engine

    args = make_args(tmp_path, profile=["lyrics_vad_soft"])
    exit_code, report = diagnostic.run_diagnostic(args, engine_builder=build_engine)

    assert exit_code == 0
    assert seen_profiles == ["lyrics_vad_soft"]
    assert seen_configs[0]["vad_filter"] is True
    assert "profile_name: lyrics_vad_soft" in report


def test_profile_all_compares_profiles_and_better_alignment_profile_wins(tmp_path: Path) -> None:
    args = make_args(tmp_path, lyrics_text="hello world", profile=["all"])

    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3:lyrics_vad_off": word_segments(
                    [("noise", 0.0, 0.4), ("words", 0.4, 0.8)]
                ),
                "raw.mp3:lyrics_vad_soft": word_segments(
                    [("hello", 0.0, 0.4), ("world", 0.4, 0.8)]
                ),
                "raw.mp3:lyrics_context": word_segments(
                    [("noise", 0.0, 0.4), ("words", 0.4, 0.8)]
                ),
            }
        ),
    )

    assert exit_code == 0
    assert "profile_name: lyrics_vad_off" in report
    assert "profile_name: lyrics_vad_soft" in report
    assert "profile_name: lyrics_context" in report
    assert "recommendation: use_raw:lyrics_vad_soft" in report


def test_profile_all_matrix_includes_raw_profile_rows(tmp_path: Path) -> None:
    args = make_args(tmp_path, profile=["all"])
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3:lyrics_vad_off": word_segments([("off", 0.0, 0.4)]),
                "raw.mp3:lyrics_vad_soft": word_segments([("soft", 0.0, 0.4)]),
                "raw.mp3:lyrics_context": word_segments([("context", 0.0, 0.4)]),
            }
        ),
    )

    assert exit_code == 0
    assert "candidate_profile_matrix:" in report
    assert "  raw | lyrics_vad_off |" in report
    assert "  raw | lyrics_vad_soft |" in report
    assert "  raw | lyrics_context |" in report


def test_profile_all_matrix_includes_demucs_vocals_profile_rows(tmp_path: Path) -> None:
    vocals_path = make_audio(tmp_path, "vocals.wav")
    args = make_args(tmp_path, vocals_audio_path=str(vocals_path), profile=["all"])
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments([("raw", 0.0, 0.4)]),
                "vocals.wav": word_segments([("vocals", 0.0, 0.4)]),
            }
        ),
    )

    assert exit_code == 0
    assert "  raw | lyrics_vad_off |" in report
    assert "  demucs_vocals | lyrics_vad_off |" in report
    assert "  demucs_vocals | lyrics_vad_soft |" in report
    assert "  demucs_vocals | lyrics_context |" in report


def test_report_prints_recommendation_reason_and_next_step(tmp_path: Path) -> None:
    args = make_args(tmp_path, lyrics_text="hello world")
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {"raw.mp3": word_segments([("hello", 0.0, 0.4), ("world", 0.4, 0.8)])}
        ),
    )

    assert exit_code == 0
    assert "decision_reason: no comparison candidate" in report
    assert "next_step: use raw/lyrics_vad_off" in report


def test_auto_vocals_lookup_finds_existing_demucs_output(monkeypatch, tmp_path: Path) -> None:
    raw_path = make_audio(tmp_path, "raw.mp3")
    audio_hash = diagnostic.generate_audio_sha256(raw_path)
    vocals_path = tmp_path / "outputs" / "demucs" / audio_hash / "vocals.wav"
    vocals_path.parent.mkdir(parents=True)
    vocals_path.write_bytes(b"fake vocals")
    monkeypatch.setattr(diagnostic, "get_output_dir", lambda: tmp_path / "outputs")

    args = make_args(
        tmp_path,
        raw_audio_path=str(raw_path),
        auto_vocals_path_from_raw=True,
    )
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments([("raw", 0.0, 0.4)]),
                "vocals.wav": word_segments([("vocals", 0.0, 0.4)]),
            }
        ),
    )

    assert exit_code == 0
    assert "auto vocals lookup found:" in report
    assert "candidate_name: demucs_vocals" in report


def test_auto_vocals_lookup_missing_continues_raw_only(monkeypatch, tmp_path: Path) -> None:
    raw_path = make_audio(tmp_path, "raw.mp3")
    monkeypatch.setattr(diagnostic, "get_output_dir", lambda: tmp_path / "outputs")
    args = make_args(
        tmp_path,
        raw_audio_path=str(raw_path),
        auto_vocals_path_from_raw=True,
    )
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for({"raw.mp3": word_segments([("raw", 0.0, 0.4)])}),
    )

    assert exit_code == 0
    assert "auto vocals lookup missing:" in report
    assert "continuing raw-only" in report
    assert "candidate_name: demucs_vocals" not in report


def test_explicit_vocals_path_wins_over_auto_lookup(monkeypatch, tmp_path: Path) -> None:
    raw_path = make_audio(tmp_path, "raw.mp3")
    explicit_vocals = make_audio(tmp_path, "explicit_vocals.wav")
    audio_hash = diagnostic.generate_audio_sha256(raw_path)
    auto_vocals = tmp_path / "outputs" / "demucs" / audio_hash / "vocals.wav"
    auto_vocals.parent.mkdir(parents=True)
    auto_vocals.write_bytes(b"auto vocals")
    monkeypatch.setattr(diagnostic, "get_output_dir", lambda: tmp_path / "outputs")

    args = make_args(
        tmp_path,
        raw_audio_path=str(raw_path),
        vocals_audio_path=str(explicit_vocals),
        auto_vocals_path_from_raw=True,
    )
    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for(
            {
                "raw.mp3": word_segments([("raw", 0.0, 0.4)]),
                "explicit_vocals.wav": word_segments([("explicit", 0.0, 0.4)]),
                "vocals.wav": word_segments([("auto", 0.0, 0.4)]),
            }
        ),
    )

    assert exit_code == 0
    assert "explicit vocals path provided; auto vocals lookup skipped" in report
    assert "explicit_vocals.wav" in report


def test_unknown_profile_returns_friendly_error(tmp_path: Path) -> None:
    args = make_args(tmp_path, profile=["missing"])

    exit_code, report = diagnostic.run_diagnostic(
        args,
        engine_builder=engine_builder_for({}),
    )

    assert exit_code == 2
    assert report.startswith("Error: Unknown Whisper profile")
