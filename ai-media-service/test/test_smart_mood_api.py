from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import sys
import time
import wave

import numpy as np
import pytest
from fastapi.testclient import TestClient

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.ai_worker.input_acquisition import AcquiredInput  # noqa: E402
from ai_lyric_system.api_server import main_api  # noqa: E402
from ai_lyric_system.smart_mood import MOOD_LABELS  # noqa: E402


TEST_SECRET = "ksquare_smart_mood_test_secret"
SAV_PATH = SERVICE_ROOT / "smart_mood_ml" / "artifacts" / "ksquare_mood_svm_rbf_v1.sav"
SCHEMA_PATH = SERVICE_ROOT / "smart_mood_ml" / "feature_schema.json"


def _write_tone_wav(path: Path, seconds: float = 2.0, freq_hz: float = 440.0) -> Path:
    sr = 22050
    t = np.linspace(0.0, seconds, int(sr * seconds), endpoint=False)
    signal = (0.3 * np.sin(2.0 * np.pi * freq_hz * t) * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sr)
        wav_file.writeframes(signal.tobytes())
    return path


@pytest.fixture(autouse=True)
def _reset_runtime_and_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_MEDIA_INTERNAL_SECRET", TEST_SECRET)
    main_api.smart_mood_runtime.clear()
    yield
    main_api.smart_mood_runtime.clear()


def test_internal_smart_mood_routes_require_secret() -> None:
    client = TestClient(main_api.app)
    assert client.get("/internal/ai/models/active").status_code == 401
    assert (
        client.get(
            "/internal/ai/models/active", headers={"x-ai-media-secret": "wrong"}
        ).status_code
        == 401
    )
    assert (
        client.post("/internal/ai/mood/predict-from-file", json={"media_file_id": 1}).status_code
        == 401
    )
    assert client.post("/internal/ai/mood/recommend-knn", json={}).status_code == 401
    assert client.post("/internal/ai/maintenance/cleanup", json={}).status_code == 401


def test_empty_ram_returns_not_loaded_and_409_triggers_auto_reload() -> None:
    client = TestClient(main_api.app)
    headers = {"x-ai-media-secret": TEST_SECRET}

    active_res = client.get("/internal/ai/models/active", headers=headers)
    assert active_res.status_code == 200
    assert active_res.json()["loaded"] is False

    pred_res = client.post(
        "/internal/ai/mood/predict-from-file",
        headers=headers,
        json={"media_file_id": 42},
    )
    assert pred_res.status_code == 409
    assert pred_res.json()["detail"]["code"] == "MODEL_NOT_LOADED"

    knn_res = client.post(
        "/internal/ai/mood/recommend-knn",
        headers=headers,
        json={"target_mood": "ENERGETIC", "limit": 5, "candidates": []},
    )
    assert knn_res.status_code == 409
    assert knn_res.json()["detail"]["code"] == "MODEL_NOT_LOADED"


def test_load_model_rejects_sha256_mismatch() -> None:
    client = TestClient(main_api.app)
    headers = {"x-ai-media-secret": TEST_SECRET}
    raw_bytes = SAV_PATH.read_bytes()

    res = client.post(
        "/internal/ai/models/load",
        headers=headers,
        files={"model_file": ("ksquare_mood_svm_rbf_v1.sav", raw_bytes, "application/octet-stream")},
        data={
            "version": "v1.0.0",
            "expected_sha256": "0" * 64,
            "feature_schema_json": SCHEMA_PATH.read_text(encoding="utf-8"),
        },
    )
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "SHA256_MISMATCH"
    assert main_api.smart_mood_runtime.get_active_status()["loaded"] is False


def test_load_real_sav_predict_from_file_and_knn_ranking(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = TestClient(main_api.app)
    headers = {"x-ai-media-secret": TEST_SECRET}
    raw_bytes = SAV_PATH.read_bytes()
    expected_sha = hashlib.sha256(raw_bytes).hexdigest()

    load_res = client.post(
        "/internal/ai/models/load",
        headers=headers,
        files={"model_file": ("ksquare_mood_svm_rbf_v1.sav", raw_bytes, "application/octet-stream")},
        data={
            "version": "v1.0.0",
            "expected_sha256": expected_sha,
            "feature_schema_json": SCHEMA_PATH.read_text(encoding="utf-8"),
        },
    )
    assert load_res.status_code == 200
    body = load_res.json()
    assert body["loaded"] is True
    assert body["version"] == "v1.0.0"
    assert body["algorithm_name"] == "SVM_RBF"
    assert body["model_sha256"] == expected_sha
    assert body["feature_count"] == 53

    # Test predict-from-file with real librosa extraction on a temporary WAV file
    temp_wav = _write_tone_wav(tmp_path / "sample_track.wav", seconds=2.0, freq_hz=440.0)
    monkeypatch.setattr(
        main_api.MediaInputAcquirer,
        "acquire",
        lambda self, payload: AcquiredInput(path=temp_wav, temporary=True, source_type="media_core"),
    )

    pred_res = client.post(
        "/internal/ai/mood/predict-from-file",
        headers=headers,
        json={"media_file_id": 101},
    )
    assert pred_res.status_code == 200
    pred = pred_res.json()
    assert pred["mood_label"] in MOOD_LABELS
    assert 0.0 <= pred["mood_confidence"] <= 1.0
    assert pred["model_version"] == "v1.0.0"
    assert len(pred["audio_features"]) == 53
    assert all(0.0 <= float(v) <= 1.0 for v in pred["audio_features"])
    assert not temp_wav.exists(), "Temporary audio file must be cleaned up after inference"

    # Test Euclidean kNN ranking with seed_features
    seed = [0.5] * 53
    near = [0.5] * 53
    mid = [0.6] * 53
    far = [0.9] * 53
    knn_res = client.post(
        "/internal/ai/mood/recommend-knn",
        headers=headers,
        json={
            "target_mood": "ENERGETIC",
            "seed_features": seed,
            "limit": 2,
            "candidates": [
                {"media_id": 10, "mood_label": "ENERGETIC", "mood_confidence": 0.95, "audio_features": far},
                {"media_id": 20, "mood_label": "ENERGETIC", "mood_confidence": 0.88, "audio_features": near},
                {"media_id": 30, "mood_label": "ENERGETIC", "mood_confidence": 0.91, "audio_features": mid},
            ],
        },
    )
    assert knn_res.status_code == 200
    items = knn_res.json()["items"]
    assert len(items) == 2
    assert [item["media_id"] for item in items] == [20, 30]
    assert items[0]["similarity_score"] == 100.0
    assert items[0]["similarity_score"] > items[1]["similarity_score"] > 0.0


def test_maintenance_cleanup_removes_only_stale_temp_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_dir = tmp_path / "temp_root"
    temp_dir.mkdir(parents=True, exist_ok=True)
    stale_file = temp_dir / "old_orphan.audio"
    fresh_file = temp_dir / "active_job.audio"
    stale_file.write_bytes(b"stale-bytes")
    fresh_file.write_bytes(b"fresh-bytes")

    old_mtime = time.time() - 3600
    os.utime(stale_file, (old_mtime, old_mtime))

    monkeypatch.setenv("AI_TEMP_ROOT", str(temp_dir))
    client = TestClient(main_api.app)
    res = client.post(
        "/internal/ai/maintenance/cleanup",
        headers={"x-ai-media-secret": TEST_SECRET},
        json={"clean_temp_files": True, "rotate_logs": True},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["temp_files_removed"] >= 1
    assert data["bytes_freed"] >= len(b"stale-bytes")
    assert not stale_file.exists()
    assert fresh_file.exists()
