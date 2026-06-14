from __future__ import annotations

import io
import sys
from dataclasses import replace
from pathlib import Path

import pytest


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.ai_worker.errors import AIJobError  # noqa: E402
from ai_lyric_system.ai_worker.input_acquisition import MediaInputAcquirer  # noqa: E402
from ai_lyric_system.config.settings import load_settings  # noqa: E402


class FakeResponse:
    def __init__(self, content: bytes) -> None:
        self.stream = io.BytesIO(content)
        self.headers = {"Content-Length": str(len(content))}

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return None

    def read(self, size: int) -> bytes:
        return self.stream.read(size)


def settings_for(tmp_path: Path):
    return replace(
        load_settings(),
        input_dir=tmp_path / "input",
        temp_root=tmp_path / "temp",
        max_audio_bytes=16,
        media_core_internal_url="http://localhost:4002",
        ai_media_internal_secret="test-secret",
    )


def test_media_core_input_downloads_to_generated_temporary_file(
    monkeypatch,
    tmp_path: Path,
) -> None:
    requests = []

    def fake_urlopen(request, timeout):
        requests.append((request, timeout))
        return FakeResponse(b"audio-bytes")

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    acquired = MediaInputAcquirer(settings_for(tmp_path)).acquire(
        {"input_source": {"type": "media_core", "file_id": 12}}
    )

    assert acquired.path.read_bytes() == b"audio-bytes"
    assert acquired.temporary is True
    assert acquired.path.parent == (tmp_path / "temp").resolve()
    assert requests[0][0].get_header("X-ai-media-secret") == "test-secret"


def test_media_core_input_enforces_streaming_size_limit(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setattr(
        "urllib.request.urlopen",
        lambda request, timeout: FakeResponse(b"x" * 17),
    )

    with pytest.raises(AIJobError) as error:
        MediaInputAcquirer(settings_for(tmp_path)).acquire(
            {"input_source": {"type": "media_core", "file_id": 1}}
        )

    assert error.value.code == "AUDIO_TOO_LARGE"
    assert list((tmp_path / "temp").glob("*")) == []


def test_staged_input_rejects_path_outside_managed_roots(tmp_path: Path) -> None:
    outside = tmp_path / "outside.mp3"
    outside.write_bytes(b"audio")

    with pytest.raises(AIJobError) as error:
        MediaInputAcquirer(settings_for(tmp_path)).acquire(
            {"audio_path": str(outside), "cleanup_audio": False}
        )

    assert error.value.code == "INPUT_PATH_NOT_ALLOWED"
