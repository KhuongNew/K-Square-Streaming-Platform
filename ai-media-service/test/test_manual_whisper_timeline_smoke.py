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

import manual_whisper_timeline_smoke as smoke  # noqa: E402


def make_args(tmp_path: Path, **overrides) -> argparse.Namespace:
    audio_path = tmp_path / "short.mp3"
    audio_path.write_bytes(b"fake audio")
    values = {
        "audio_path": str(audio_path),
        "model": "tiny",
        "language": None,
        "device": "cpu",
        "compute_type": None,
        "preview_words": 2,
    }
    values.update(overrides)
    return argparse.Namespace(**values)


def test_build_parser_help_does_not_require_engine_import() -> None:
    parser = smoke.build_parser()

    help_text = parser.format_help()

    assert "Manual Whisper timeline smoke test" in help_text
    assert "--audio-path" in help_text


def test_run_smoke_with_fake_word_timestamp_engine(tmp_path: Path) -> None:
    def fake_engine_builder(**kwargs):
        assert kwargs["model"] == "tiny"

        def fake_engine(audio_path: Path, context):
            return [
                {
                    "words": [
                        {"word": "Hello", "start": 0.0, "end": 0.4},
                        {"word": "world", "start": 0.4, "end": 0.8},
                    ]
                }
            ]

        return fake_engine

    exit_code, message = smoke.run_smoke(
        make_args(tmp_path),
        engine_builder=fake_engine_builder,
    )

    assert exit_code == 0
    assert "has_word_timestamps: True" in message
    assert "word_count: 2" in message
    assert "0: Hello [0.000 -> 0.400]" in message
    assert "warnings: -" in message


def test_run_smoke_with_segment_only_engine_reports_warning(tmp_path: Path) -> None:
    def fake_engine_builder(**kwargs):
        def fake_engine(audio_path: Path, context):
            return [{"text": "Hello world", "start": 1.0, "end": 3.0}]

        return fake_engine

    exit_code, message = smoke.run_smoke(
        make_args(tmp_path),
        engine_builder=fake_engine_builder,
    )

    assert exit_code == 0
    assert "has_word_timestamps: False" in message
    assert "word_count: 2" in message
    assert "word timestamps were unavailable" in message


def test_run_smoke_engine_builder_failure_returns_nonzero(tmp_path: Path) -> None:
    def fake_engine_builder(**kwargs):
        raise RuntimeError("model unavailable")

    exit_code, message = smoke.run_smoke(
        make_args(tmp_path),
        engine_builder=fake_engine_builder,
    )

    assert exit_code == 2
    assert message == "Error: model unavailable"


def test_run_smoke_missing_audio_returns_nonzero(tmp_path: Path) -> None:
    def fake_engine_builder(**kwargs):
        def fake_engine(audio_path: Path, context):
            return []

        return fake_engine

    exit_code, message = smoke.run_smoke(
        make_args(tmp_path, audio_path=str(tmp_path / "missing.mp3")),
        engine_builder=fake_engine_builder,
    )

    assert exit_code == 2
    assert "timeline: unavailable" in message
    assert "audio_path does not exist or is not a file" in message


def test_main_prints_summary_with_fake_engine(monkeypatch, capsys, tmp_path: Path) -> None:
    def fake_run_smoke(args):
        return 0, "has_word_timestamps: True\nword_count: 1"

    monkeypatch.setattr(smoke, "run_smoke", fake_run_smoke)

    exit_code = smoke.main(["--audio-path", str(tmp_path / "short.mp3")])

    captured = capsys.readouterr()
    assert exit_code == 0
    assert "has_word_timestamps: True" in captured.out
