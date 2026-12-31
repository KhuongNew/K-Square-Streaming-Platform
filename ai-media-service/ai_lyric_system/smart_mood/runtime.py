"""In-RAM Smart Mood model runtime, SHA-256 verification, Euclidean kNN ranking & cleanup."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import hmac
import io
import json
from pathlib import Path
import threading
import time
from typing import Any, Callable

import joblib
import numpy as np
import sklearn

from ai_lyric_system.smart_mood.feature_extractor import (
    FEATURE_NAMES,
    extract_audio_features,
)

MOOD_LABELS: tuple[str, ...] = (
    "ENERGETIC",
    "HAPPY_CHILL",
    "SAD_BALLAD",
    "FOCUS_ACOUSTIC",
)
MAX_MODEL_BYTES = 25 * 1024 * 1024  # 25 MB contract limit
ORPHAN_TEMP_MAX_AGE_SECONDS = 15 * 60
LOG_ROTATE_MAX_BYTES = 5 * 1024 * 1024


class SmartMoodError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


@dataclass(frozen=True)
class LoadedMoodModel:
    model: Any
    version: str
    model_sha256: str
    file_size_bytes: int
    algorithm_name: str
    sklearn_version: str
    feature_names: tuple[str, ...]
    clip_bounds: dict[str, tuple[float, float]]
    classes: tuple[str, ...]
    loaded_at: str


def _parse_feature_schema(
    feature_schema_raw: str | dict[str, Any] | list[Any] | None,
) -> tuple[tuple[str, ...], dict[str, tuple[float, float]]]:
    if feature_schema_raw is None or feature_schema_raw == "":
        return tuple(FEATURE_NAMES), {}

    parsed: Any = feature_schema_raw
    if isinstance(feature_schema_raw, str):
        try:
            parsed = json.loads(feature_schema_raw)
        except json.JSONDecodeError as exc:
            raise SmartMoodError(
                400, "INVALID_FEATURE_SCHEMA", "feature_schema_json is not valid JSON"
            ) from exc

    feature_names: list[str] = []
    clip_bounds: dict[str, tuple[float, float]] = {}

    if isinstance(parsed, list):
        feature_names = [str(item).strip() for item in parsed if str(item).strip()]
    elif isinstance(parsed, dict):
        raw_names = parsed.get("feature_names") or parsed.get("features")
        if raw_names is None:
            raw_names = list(FEATURE_NAMES)
        if not isinstance(raw_names, list) or not raw_names:
            raise SmartMoodError(
                400, "INVALID_FEATURE_SCHEMA", "feature_schema_json must contain feature_names"
            )
        feature_names = [str(item).strip() for item in raw_names if str(item).strip()]
        raw_bounds = (
            parsed.get("outlier_clip_bounds")
            or parsed.get("clip_bounds")
            or parsed.get("feature_bounds")
        )
        if isinstance(raw_bounds, dict):
            for fname, bounds in raw_bounds.items():
                if isinstance(bounds, dict):
                    low = bounds.get("low", bounds.get("q01"))
                    high = bounds.get("high", bounds.get("q99"))
                    if low is not None and high is not None:
                        clip_bounds[str(fname)] = (float(low), float(high))
                elif isinstance(bounds, (list, tuple)) and len(bounds) == 2:
                    clip_bounds[str(fname)] = (float(bounds[0]), float(bounds[1]))
    else:
        raise SmartMoodError(
            400, "INVALID_FEATURE_SCHEMA", "feature_schema_json must be a JSON object or array"
        )

    if not feature_names:
        feature_names = list(FEATURE_NAMES)
    return tuple(feature_names), clip_bounds


def _infer_algorithm_name(model: Any) -> str:
    estimator = model
    if hasattr(model, "named_steps") and isinstance(model.named_steps, dict):
        steps = list(model.named_steps.values())
        if steps:
            estimator = steps[-1]
    elif hasattr(model, "steps") and model.steps:
        estimator = model.steps[-1][1]

    cls_name = estimator.__class__.__name__
    if cls_name == "SVC":
        kernel = str(getattr(estimator, "kernel", "rbf")).upper()
        return f"SVM_{kernel}"
    if cls_name == "VotingClassifier":
        return "MULTISCALE_SVM_ENSEMBLE"
    return cls_name


HIGH_IMPORTANCE_FEATURES = frozenset({
    "tempo",
    "onset_strength_mean",
    "onset_strength_std",
    "rms_mean",
    "percussive_rms_mean",
    "percussive_harmonic_ratio",
})

VALENCE_HARMONIC_FEATURES = frozenset({
    "harmonic_rms_mean",
    "spectral_centroid_mean",
    "spectral_rolloff_mean",
    "spectral_flatness_mean",
    "chroma_stft_mean",
    "spectral_contrast_2_mean",
    "spectral_contrast_3_mean",
    "spectral_contrast_4_mean",
    "spectral_contrast_5_mean",
    "spectral_contrast_6_mean",
    "spectral_contrast_7_mean",
    "mfcc_1_mean",
    "mfcc_2_mean",
})


def _build_psychoacoustic_weights(feature_names: tuple[str, ...], dim: int) -> np.ndarray:
    """Assign higher weights to emotion-discriminative arousal/valence features and attenuate noisy frame stds."""
    if len(feature_names) != dim:
        return np.ones(dim, dtype=np.float64)
    weights = np.ones(dim, dtype=np.float64)
    for idx, fname in enumerate(feature_names):
        if fname in HIGH_IMPORTANCE_FEATURES:
            weights[idx] = 2.4
        elif fname in VALENCE_HARMONIC_FEATURES:
            weights[idx] = 1.9
        elif fname.endswith("_std"):
            weights[idx] = 0.35
        else:
            weights[idx] = 1.0
    return weights


def _coerce_feature_vector(
    value: Any, expected_names: tuple[str, ...]
) -> np.ndarray | None:
    if isinstance(value, (list, tuple)):
        try:
            arr = np.asarray([float(v) for v in value], dtype=np.float64)
        except (TypeError, ValueError):
            return None
        return arr if arr.size > 0 and np.all(np.isfinite(arr)) else None

    if isinstance(value, dict):
        keys = [name for name in expected_names if name in value]
        ordered = [value[k] for k in keys] if len(keys) == len(expected_names) else list(value.values())
        try:
            arr = np.asarray([float(v) for v in ordered], dtype=np.float64)
        except (TypeError, ValueError):
            return None
        return arr if arr.size > 0 and np.all(np.isfinite(arr)) else None

    return None


class SmartMoodRuntime:
    """Thread-safe in-RAM Smart Mood model host (zero on-disk .sav persistence)."""

    def __init__(
        self,
        feature_extractor: Callable[[str | Path], dict[str, float]] = extract_audio_features,
    ) -> None:
        self._lock = threading.RLock()
        self._active: LoadedMoodModel | None = None
        self._feature_extractor = feature_extractor

    def clear(self) -> None:
        with self._lock:
            self._active = None

    def get_active_status(self) -> dict[str, Any]:
        with self._lock:
            if self._active is None:
                return {
                    "loaded": False,
                    "version": None,
                    "algorithm_name": None,
                    "sklearn_version": sklearn.__version__,
                    "model_sha256": None,
                    "file_size_bytes": None,
                    "feature_count": 0,
                    "classes": [],
                    "loaded_at": None,
                }
            state = self._active
            return {
                "loaded": True,
                "version": state.version,
                "algorithm_name": state.algorithm_name,
                "sklearn_version": state.sklearn_version,
                "model_sha256": state.model_sha256,
                "file_size_bytes": state.file_size_bytes,
                "feature_count": len(state.feature_names),
                "classes": list(state.classes),
                "loaded_at": state.loaded_at,
            }

    def load_model_bytes(
        self,
        raw_bytes: bytes,
        *,
        version: str,
        expected_sha256: str,
        feature_schema_json: str | dict[str, Any] | list[Any] | None = None,
    ) -> dict[str, Any]:
        if not raw_bytes:
            raise SmartMoodError(400, "EMPTY_MODEL_FILE", "Uploaded .sav file is empty")
        if len(raw_bytes) > MAX_MODEL_BYTES:
            raise SmartMoodError(
                413, "MODEL_TOO_LARGE", "Uploaded .sav file exceeds 25 MB limit"
            )

        clean_version = str(version or "").strip()
        if not clean_version:
            raise SmartMoodError(400, "INVALID_VERSION", "Model version is required")

        clean_expected = str(expected_sha256 or "").strip().lower()
        actual_sha256 = hashlib.sha256(raw_bytes).hexdigest().lower()
        if not clean_expected or not hmac.compare_digest(actual_sha256, clean_expected):
            raise SmartMoodError(
                422,
                "SHA256_MISMATCH",
                "Uploaded .sav SHA-256 does not match expected_sha256",
            )

        feature_names, clip_bounds = _parse_feature_schema(feature_schema_json)

        try:
            model = joblib.load(io.BytesIO(raw_bytes))
        except Exception as exc:  # noqa: BLE001
            raise SmartMoodError(
                422,
                "MODEL_DESERIALIZATION_FAILED",
                f"Failed to deserialize .sav model in RAM: {exc}",
            ) from exc

        if not hasattr(model, "predict") or not hasattr(model, "predict_proba"):
            raise SmartMoodError(
                422,
                "INVALID_MODEL_CONTRACT",
                "Loaded model must implement predict() and predict_proba()",
            )

        raw_classes = getattr(model, "classes_", None)
        classes = (
            tuple(str(c).strip().upper() for c in raw_classes)
            if raw_classes is not None
            else MOOD_LABELS
        )

        new_state = LoadedMoodModel(
            model=model,
            version=clean_version,
            model_sha256=actual_sha256,
            file_size_bytes=len(raw_bytes),
            algorithm_name=_infer_algorithm_name(model),
            sklearn_version=sklearn.__version__,
            feature_names=feature_names,
            clip_bounds=clip_bounds,
            classes=classes,
            loaded_at=datetime.now(timezone.utc).isoformat(),
        )

        with self._lock:
            self._active = new_state

        return self.get_active_status()

    def _require_loaded(self) -> LoadedMoodModel:
        with self._lock:
            if self._active is None:
                raise SmartMoodError(
                    409,
                    "MODEL_NOT_LOADED",
                    "No active Smart Mood model is loaded in RAM",
                )
            return self._active

    def predict_from_audio_path(self, audio_path: str | Path) -> dict[str, Any]:
        state = self._require_loaded()
        started = time.perf_counter()

        try:
            raw_feats = self._feature_extractor(audio_path)
        except Exception as exc:  # noqa: BLE001
            raise SmartMoodError(
                422, "AUDIO_FEATURE_EXTRACTION_FAILED", str(exc)
            ) from exc

        row_values: list[float] = []
        for fname in state.feature_names:
            if fname not in raw_feats:
                raise SmartMoodError(
                    422,
                    "MISSING_AUDIO_FEATURE",
                    f"Extracted features missing required column: {fname}",
                )
            val = float(raw_feats[fname])
            if fname in state.clip_bounds:
                low, high = state.clip_bounds[fname]
                val = float(np.clip(val, low, high))
            row_values.append(val)

        x_raw = np.asarray([row_values], dtype=np.float64)
        probas = np.asarray(state.model.predict_proba(x_raw)[0], dtype=np.float64)
        best_idx = int(np.argmax(probas))
        mood_label = str(state.classes[best_idx]).strip().upper()
        mood_confidence = float(np.clip(probas[best_idx], 0.0, 1.0))

        # Produce normalized [0, 1] vector matching the pipeline's scaler for Euclidean kNN
        scaled_vec: np.ndarray
        if hasattr(state.model, "named_steps") and "scaler" in state.model.named_steps:
            scaled_vec = np.asarray(
                state.model.named_steps["scaler"].transform(x_raw)[0], dtype=np.float64
            )
            scaled_vec = np.clip(scaled_vec, 0.0, 1.0)
        else:
            scaled_vec = np.clip(x_raw[0], 0.0, 1.0)

        latency_ms = round((time.perf_counter() - started) * 1000.0, 3)
        probabilities = {
            str(cls): round(float(p), 6) for cls, p in zip(state.classes, probas)
        }

        return {
            "mood_label": mood_label,
            "mood_confidence": round(mood_confidence, 4),
            "model_version": state.version,
            "audio_features": [round(float(v), 6) for v in scaled_vec],
            "probabilities": probabilities,
            "latency_ms": latency_ms,
        }

    def recommend_knn(
        self,
        *,
        target_mood: str | None,
        seed_features: Any,
        prompt: str | None,
        limit: int,
        candidates: list[dict[str, Any]],
    ) -> dict[str, Any]:
        state = self._require_loaded()
        started = time.perf_counter()
        safe_limit = max(1, min(int(limit or 20), 100))

        parsed_candidates: list[tuple[dict[str, Any], np.ndarray]] = []
        for cand in candidates or []:
            vec = _coerce_feature_vector(cand.get("audio_features"), state.feature_names)
            if vec is None:
                continue
            parsed_candidates.append((cand, vec))

        if not parsed_candidates:
            return {
                "model_version": state.version,
                "target_mood": target_mood,
                "prompt": prompt,
                "items": [],
                "latency_ms": round((time.perf_counter() - started) * 1000.0, 3),
            }

        ref_vec = _coerce_feature_vector(seed_features, state.feature_names)
        if ref_vec is None:
            # Compute confidence-weighted centroid for target_mood (or all valid candidates)
            target_upper = str(target_mood).strip().upper() if target_mood else None
            matching = [
                (cand, vec)
                for cand, vec in parsed_candidates
                if not target_upper
                or str(cand.get("mood_label") or "").strip().upper() == target_upper
            ]
            pool = matching if matching else parsed_candidates
            dim = pool[0][1].shape[0]
            same_dim = [(c, v) for c, v in pool if v.shape[0] == dim]
            weights = np.asarray(
                [max(0.01, float(c.get("mood_confidence") or 0.5)) for c, _ in same_dim],
                dtype=np.float64,
            )
            matrix = np.vstack([v for _, v in same_dim])
            ref_vec = np.average(matrix, axis=0, weights=weights)

        feature_weights = _build_psychoacoustic_weights(
            state.feature_names, int(ref_vec.shape[0])
        )
        weight_sum = float(np.sum(feature_weights))
        sqrt_w = np.sqrt(feature_weights)
        ref_weighted = ref_vec * sqrt_w
        ref_norm = float(np.linalg.norm(ref_weighted))

        scored: list[dict[str, Any]] = []
        for cand, vec in parsed_candidates:
            if vec.shape[0] != ref_vec.shape[0]:
                continue
            diff = vec - ref_vec
            raw_euclid = float(np.linalg.norm(diff))
            weighted_rmse = float(
                np.sqrt(np.sum(feature_weights * (diff ** 2)) / max(weight_sum, 1e-9))
            )
            if raw_euclid <= 1e-12:
                similarity_score = 100.0
            else:
                vec_weighted = vec * sqrt_w
                vec_norm = float(np.linalg.norm(vec_weighted))
                if ref_norm > 1e-12 and vec_norm > 1e-12:
                    cos_sim = float(
                        np.clip(
                            np.dot(vec_weighted, ref_weighted) / (vec_norm * ref_norm),
                            0.0,
                            1.0,
                        )
                    )
                else:
                    cos_sim = 0.0
                # Dimension-invariant weighted exponential RBF + weighted cosine alignment
                rbf_sim = float(np.exp(-2.35 * weighted_rmse))
                similarity_score = round(100.0 * (0.68 * rbf_sim + 0.32 * cos_sim), 2)

            scored.append(
                {
                    "media_id": int(cand.get("media_id", cand.get("id", 0))),
                    "mood_label": cand.get("mood_label"),
                    "mood_confidence": float(cand.get("mood_confidence") or 0.0),
                    "euclidean_distance": round(raw_euclid, 6),
                    "weighted_distance": round(weighted_rmse, 6),
                    "similarity_score": similarity_score,
                }
            )

        scored.sort(
            key=lambda item: (item["similarity_score"], item["mood_confidence"]),
            reverse=True,
        )

        return {
            "model_version": state.version,
            "target_mood": target_mood,
            "prompt": prompt,
            "items": scored[:safe_limit],
            "latency_ms": round((time.perf_counter() - started) * 1000.0, 3),
        }

    def run_cleanup(
        self,
        *,
        temp_roots: list[Path],
        log_dir: Path | None = None,
        clean_temp_files: bool = True,
        rotate_logs: bool = True,
        max_age_seconds: int = ORPHAN_TEMP_MAX_AGE_SECONDS,
    ) -> dict[str, Any]:
        now = time.time()
        temp_files_removed = 0
        bytes_freed = 0
        logs_rotated = 0

        if clean_temp_files:
            for root in temp_roots:
                if not root or not root.exists():
                    continue
                for entry in root.rglob("*"):
                    if not entry.is_file():
                        continue
                    try:
                        stat = entry.stat()
                        if (now - stat.st_mtime) >= max_age_seconds:
                            size = stat.st_size
                            entry.unlink(missing_ok=True)
                            temp_files_removed += 1
                            bytes_freed += size
                    except OSError:
                        continue

        if rotate_logs and log_dir and log_dir.exists():
            for log_file in log_dir.glob("*.log"):
                try:
                    stat = log_file.stat()
                    if stat.st_size >= LOG_ROTATE_MAX_BYTES:
                        rotated = log_file.with_suffix(".log.1")
                        log_file.replace(rotated)
                        logs_rotated += 1
                except OSError:
                    continue

        return {
            "clean_temp_files": bool(clean_temp_files),
            "rotate_logs": bool(rotate_logs),
            "temp_files_removed": temp_files_removed,
            "bytes_freed": bytes_freed,
            "logs_rotated": logs_rotated,
            "executed_at": datetime.now(timezone.utc).isoformat(),
        }
