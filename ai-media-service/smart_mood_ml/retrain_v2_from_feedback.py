"""Offline Retraining Pipeline (v2.0.0) from Clean Recommendation Feedback CSV/JSON.

Reads the clean feedback exported from:
  GET /api/admin/ai-models/feedback-export?format=csv (or json)
Applies defense-in-depth filtering:
  1. Drops `user_id` immediately (privacy protection).
  2. Excludes any row with `is_poison_suspect == 1` if present.
  3. Combines clean feedback vectors with the 1,600-track base dataset (in [0, 1] feature space)
     while preserving track-level anti-leakage evaluation.
  4. Exports `ksquare_mood_svm_rbf_v2.sav` (scikit-learn==1.5.2) + `ksquare_mood_v2_metadata.json`
     with SHA-256 ready for AdminAIModels hot-activation & rollback demo.
"""
from __future__ import annotations

import argparse
import csv
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import sklearn
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler
from sklearn.svm import SVC

MOOD_LABELS: tuple[str, ...] = (
    "ENERGETIC",
    "HAPPY_CHILL",
    "SAD_BALLAD",
    "FOCUS_ACOUSTIC",
)
HERE = Path(__file__).resolve().parent
DEFAULT_SCHEMA_PATH = HERE / "feature_schema.json"
DEFAULT_ARTIFACTS_DIR = HERE / "artifacts"
DEFAULT_V1_META_PATH = DEFAULT_ARTIFACTS_DIR / "ksquare_mood_v1_metadata.json"


def load_feature_schema(schema_path: Path = DEFAULT_SCHEMA_PATH) -> tuple[list[str], dict[str, tuple[float, float]]]:
    data = json.loads(schema_path.read_text(encoding="utf-8"))
    feature_names = [str(x) for x in data["feature_names"]]
    clip_bounds: dict[str, tuple[float, float]] = {}
    raw_bounds = data.get("outlier_clip_bounds") or data.get("clip_bounds") or {}
    for k, v in raw_bounds.items():
        if isinstance(v, dict) and "low" in v and "high" in v:
            clip_bounds[str(k)] = (float(v["low"]), float(v["high"]))
        elif isinstance(v, (list, tuple)) and len(v) == 2:
            clip_bounds[str(k)] = (float(v[0]), float(v[1]))
    return feature_names, clip_bounds


def _parse_audio_features(raw_val: Any, feature_names: list[str]) -> list[float] | None:
    if raw_val is None or raw_val == "":
        return None
    parsed = raw_val
    if isinstance(raw_val, str):
        try:
            parsed = json.loads(raw_val)
        except json.JSONDecodeError:
            return None

    if isinstance(parsed, list):
        if len(parsed) != len(feature_names):
            return None
        try:
            vec = [float(v) for v in parsed]
        except (TypeError, ValueError):
            return None
        return vec if all(np.isfinite(vec)) else None

    if isinstance(parsed, dict):
        if not all(name in parsed for name in feature_names):
            return None
        try:
            vec = [float(parsed[name]) for name in feature_names]
        except (TypeError, ValueError):
            return None
        return vec if all(np.isfinite(vec)) else None

    return None


def load_clean_feedback(
    feedback_path: Path,
    feature_names: list[str],
) -> tuple[list[list[float]], list[str], list[float], dict[str, int]]:
    """Load and sanitize feedback exported from /api/admin/ai-models/feedback-export."""
    if feedback_path.suffix.lower() == ".json":
        payload = json.loads(feedback_path.read_text(encoding="utf-8"))
        rows = payload.get("items", payload) if isinstance(payload, dict) else payload
    else:
        with feedback_path.open("r", encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))

    stats = {
        "total_rows_read": len(rows),
        "dropped_poison_suspect": 0,
        "dropped_invalid_features": 0,
        "dropped_ambiguous_dislike": 0,
        "accepted_like": 0,
        "accepted_corrective_dislike": 0,
    }
    x_fb: list[list[float]] = []
    y_fb: list[str] = []
    w_fb: list[float] = []

    for raw_row in rows:
        # Defense in depth: strip user_id immediately so it is never used downstream
        row = {k: v for k, v in raw_row.items() if k != "user_id"}

        # Defense in depth: exclude poison suspects if present
        poison_val = str(row.get("is_poison_suspect", "0")).strip().lower()
        if poison_val in {"1", "true", "yes"}:
            stats["dropped_poison_suspect"] += 1
            continue

        vec = _parse_audio_features(
            row.get("audio_features_json") or row.get("audio_features"),
            feature_names,
        )
        if vec is None:
            stats["dropped_invalid_features"] += 1
            continue

        fb_type = str(row.get("feedback_type", "")).strip().upper()
        mood_ctx = str(row.get("mood_context", "")).strip().upper()
        pred_lbl = str(row.get("predicted_mood_label", "")).strip().upper()

        if fb_type == "LIKE":
            target = mood_ctx if mood_ctx in MOOD_LABELS else pred_lbl
            if target in MOOD_LABELS:
                x_fb.append(vec)
                y_fb.append(target)
                w_fb.append(1.5)
                stats["accepted_like"] += 1
        elif fb_type == "DISLIKE":
            # Only use DISLIKE as a corrective label when user explicitly requested a different mood_context
            if mood_ctx in MOOD_LABELS and pred_lbl in MOOD_LABELS and mood_ctx != pred_lbl:
                x_fb.append(vec)
                y_fb.append(mood_ctx)
                w_fb.append(1.25)
                stats["accepted_corrective_dislike"] += 1
            else:
                stats["dropped_ambiguous_dislike"] += 1

    return x_fb, y_fb, w_fb, stats


def load_base_dataset(
    base_csv: Path,
    feature_names: list[str],
    clip_bounds: dict[str, tuple[float, float]],
) -> tuple[np.ndarray, np.ndarray]:
    with base_csv.open("r", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))

    x_list: list[list[float]] = []
    y_list: list[str] = []
    for row in rows:
        lbl = str(row.get("mood_label", "")).strip().upper()
        if lbl not in MOOD_LABELS:
            continue
        vec: list[float] = []
        for fname in feature_names:
            val = float(row[fname])
            if fname in clip_bounds:
                low, high = clip_bounds[fname]
                val = float(np.clip(val, low, high))
            vec.append(val)
        x_list.append(vec)
        y_list.append(lbl)

    return np.asarray(x_list, dtype=np.float64), np.asarray(y_list, dtype=object)


def train_and_export_v2(
    *,
    base_csv: Path,
    feedback_path: Path | None,
    output_dir: Path,
    version: str = "v2.0.0",
    schema_path: Path = DEFAULT_SCHEMA_PATH,
    svm_c: float = 10.0,
    class_weight: str | dict[str, float] | None = None,
) -> dict[str, Any]:
    feature_names, clip_bounds = load_feature_schema(schema_path)
    x_base_raw, y_base = load_base_dataset(base_csv, feature_names, clip_bounds)

    # Fit scaler on base raw dataset so we can invert scaled [0, 1] feedback vectors
    # back into raw domain before fitting the unified Pipeline(MinMaxScaler + SVC).
    base_scaler = MinMaxScaler(feature_range=(0.0, 1.0), clip=True)
    base_scaler.fit(x_base_raw)

    x_all = x_base_raw
    y_all = y_base
    sample_weights = np.ones(len(y_base), dtype=np.float64)
    feedback_stats: dict[str, int] = {
        "total_rows_read": 0,
        "dropped_poison_suspect": 0,
        "dropped_invalid_features": 0,
        "dropped_ambiguous_dislike": 0,
        "accepted_like": 0,
        "accepted_corrective_dislike": 0,
    }

    if feedback_path is not None and feedback_path.exists():
        x_fb_scaled, y_fb, w_fb, feedback_stats = load_clean_feedback(feedback_path, feature_names)
        if x_fb_scaled:
            x_fb_arr = np.asarray(x_fb_scaled, dtype=np.float64)
            # If feedback features are already normalized [0, 1], map back to raw scale for unified Pipeline
            if float(np.max(x_fb_arr)) <= 1.05 and float(np.min(x_fb_arr)) >= -0.05:
                x_fb_raw = base_scaler.inverse_transform(np.clip(x_fb_arr, 0.0, 1.0))
            else:
                x_fb_raw = x_fb_arr
            x_all = np.vstack([x_base_raw, x_fb_raw])
            y_all = np.concatenate([y_base, np.asarray(y_fb, dtype=object)])
            sample_weights = np.concatenate([sample_weights, np.asarray(w_fb, dtype=np.float64)])

    def _build_pipeline() -> Pipeline:
        return Pipeline(
            [
                ("scaler", MinMaxScaler(feature_range=(0.0, 1.0), clip=True)),
                (
                    "classifier",
                    SVC(
                        kernel="rbf",
                        C=svm_c,
                        gamma="scale",
                        class_weight=class_weight,
                        probability=True,
                        random_state=42,
                    ),
                ),
            ]
        )

    # Evaluate cleanly on the 1,600-track benchmark (10-fold Stratified CV + 80/20 holdout)
    # so v1 vs v2 metrics are directly comparable without feedback-induced leakage.
    skf = StratifiedKFold(n_splits=10, shuffle=True, random_state=42)
    oof_preds = cross_val_predict(_build_pipeline(), x_base_raw, y_base, cv=skf)
    cv10_acc = float(accuracy_score(y_base, oof_preds))
    cv10_f1 = float(f1_score(y_base, oof_preds, average="macro"))
    cv10_cm = confusion_matrix(y_base, oof_preds, labels=list(MOOD_LABELS)).tolist()

    x_tr, x_te, y_tr, y_te = train_test_split(
        x_base_raw, y_base, test_size=0.2, stratify=y_base, random_state=42
    )
    holdout_pipe = _build_pipeline()
    holdout_pipe.fit(x_tr, y_tr)
    te_preds = holdout_pipe.predict(x_te)
    test_acc = float(accuracy_score(y_te, te_preds))
    test_f1 = float(f1_score(y_te, te_preds, average="macro"))
    test_cm = confusion_matrix(y_te, te_preds, labels=list(MOOD_LABELS)).tolist()

    prec, rec, f1_per_cls, supp = precision_recall_fscore_support(
        y_base, oof_preds, labels=list(MOOD_LABELS), zero_division=0
    )
    per_segment = []
    for idx, lbl in enumerate(MOOD_LABELS):
        total = int(supp[idx])
        correct = int(cv10_cm[idx][idx])
        wrong = total - correct
        per_segment.append(
            {
                "mood_label": lbl,
                "total": total,
                "correct": correct,
                "wrong": wrong,
                "error_rate_pct": round(100.0 * wrong / total, 2) if total else 0.0,
                "precision": round(float(prec[idx]), 4),
                "recall": round(float(rec[idx]), 4),
                "f1_score": round(float(f1_per_cls[idx]), 4),
            }
        )

    # Fit final production v2 Pipeline on all clean data (base + clean feedback)
    final_pipe = _build_pipeline()
    final_pipe.fit(x_all, y_all, classifier__sample_weight=sample_weights)

    output_dir.mkdir(parents=True, exist_ok=True)
    sav_name = f"ksquare_mood_svm_rbf_{version.split('.')[0]}.sav"
    sav_path = output_dir / sav_name
    joblib.dump(final_pipe, sav_path, compress=3)

    raw_bytes = sav_path.read_bytes()
    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    v1_comparison: dict[str, Any] = {}
    if DEFAULT_V1_META_PATH.exists():
        v1_meta = json.loads(DEFAULT_V1_META_PATH.read_text(encoding="utf-8"))
        v1_comparison = {
            "v1_accuracy": v1_meta.get("accuracy"),
            "v2_accuracy": round(cv10_acc, 4),
            "delta_accuracy": round(cv10_acc - float(v1_meta.get("accuracy", 0.0)), 4),
            "v1_f1_macro": v1_meta.get("f1_macro"),
            "v2_f1_macro": round(cv10_f1, 4),
            "delta_f1_macro": round(cv10_f1 - float(v1_meta.get("f1_macro", 0.0)), 4),
        }

    metadata = {
        "version": version,
        "file_name": sav_name,
        "algorithm_name": "SVM_RBF_BALANCED",
        "sklearn_version": sklearn.__version__,
        "hyperparameters": {
            "kernel": "rbf",
            "C": svm_c,
            "gamma": "scale",
            "class_weight": class_weight,
        },
        "accuracy": round(cv10_acc, 4),
        "test_80_20_accuracy": round(test_acc, 4),
        "f1_macro": round(cv10_f1, 4),
        "test_80_20_f1_macro": round(test_f1, 4),
        "model_sha256": sha256,
        "file_size_bytes": len(raw_bytes),
        "classes": [str(c) for c in final_pipe.classes_],
        "training_samples_total": int(len(y_all)),
        "base_samples": int(len(y_base)),
        "feedback_stats": feedback_stats,
        "v1_vs_v2_comparison": v1_comparison,
        "confusion_matrix_json": {
            "labels": list(MOOD_LABELS),
            "cv10_oof_1600": cv10_cm,
            "test_80_20_320": test_cm,
        },
        "error_distribution_4_segments": per_segment,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    meta_path = output_dir / f"ksquare_mood_{version.split('.')[0]}_metadata.json"
    meta_path.write_text(json.dumps(metadata, indent=2, ensure_ascii=False), encoding="utf-8")
    return metadata


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Retrain K-Square Smart Mood v2 (.sav) from base dataset + clean feedback CSV/JSON."
    )
    parser.add_argument(
        "--base-dataset",
        type=Path,
        default=Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments\mood_dataset_day16_1600_full53_raw.csv"),
        help="Path to the 1,600-track base raw CSV dataset.",
    )
    parser.add_argument(
        "--feedback-csv",
        type=Path,
        default=None,
        help="Optional path to clean feedback CSV/JSON exported from /api/admin/ai-models/feedback-export.",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_ARTIFACTS_DIR,
        help="Directory to write ksquare_mood_svm_rbf_v2.sav and metadata JSON.",
    )
    parser.add_argument("--version", type=str, default="v2.0.0")
    parser.add_argument("--svm-c", type=float, default=10.0)
    args = parser.parse_args()

    meta = train_and_export_v2(
        base_csv=args.base_dataset,
        feedback_path=args.feedback_csv,
        output_dir=args.output_dir,
        version=args.version,
        svm_c=args.svm_c,
    )
    print(
        json.dumps(
            {
                "version": meta["version"],
                "file_name": meta["file_name"],
                "file_size_bytes": meta["file_size_bytes"],
                "model_sha256": meta["model_sha256"],
                "accuracy": meta["accuracy"],
                "f1_macro": meta["f1_macro"],
                "v1_vs_v2_comparison": meta["v1_vs_v2_comparison"],
                "feedback_stats": meta["feedback_stats"],
            },
            indent=2,
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
