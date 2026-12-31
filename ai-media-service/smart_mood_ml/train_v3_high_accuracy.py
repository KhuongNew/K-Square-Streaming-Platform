"""Train & benchmark Smart Mood v3.0.0 on 1,600 independent tracks (exact same 10-fold CV split random_state=42 as v1/v2)."""
from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier, VotingClassifier
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler, StandardScaler
from sklearn.svm import SVC

HERE = Path(__file__).resolve().parent
RAW_CSV = HERE / "dataset" / "mood_dataset_day16_1600_full53_raw.csv"
SCHEMA_PATH = HERE / "feature_schema.json"
ARTIFACTS_DIR = HERE / "artifacts"

MOOD_LABELS = ["ENERGETIC", "HAPPY_CHILL", "SAD_BALLAD", "FOCUS_ACOUSTIC"]


def load_data():
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    fnames = [str(x) for x in schema["feature_names"]]
    bounds = {}
    for k, v in (schema.get("clip_bounds") or {}).items():
        low = v.get("q01", v.get("low"))
        high = v.get("q99", v.get("high"))
        if low is not None and high is not None:
            bounds[k] = (float(low), float(high))

    with RAW_CSV.open("r", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))

    X, y = [], []
    for r in rows:
        lbl = r["mood_label"].strip().upper()
        if lbl not in MOOD_LABELS:
            continue
        vec = []
        for fn in fnames:
            val = float(r[fn])
            if fn in bounds:
                val = float(np.clip(val, bounds[fn][0], bounds[fn][1]))
            vec.append(val)
        X.append(vec)
        y.append(lbl)
    return np.asarray(X, dtype=np.float64), np.asarray(y, dtype=object), fnames, schema


def main():
    X, y, fnames, schema = load_data()
    cv = StratifiedKFold(n_splits=10, shuffle=True, random_state=42)

    str_weights = {"ENERGETIC": 1.0, "FOCUS_ACOUSTIC": 1.22, "HAPPY_CHILL": 1.25, "SAD_BALLAD": 1.0}
    # Inside VotingClassifier, sklearn LabelEncoder sorts classes alphabetically:
    # 0=ENERGETIC, 1=FOCUS_ACOUSTIC, 2=HAPPY_CHILL, 3=SAD_BALLAD
    int_weights = {0: 1.0, 1: 1.22, 2: 1.25, 3: 1.0}

    candidates = {
        "v1_ref_svm_c8": Pipeline([
            ("scaler", MinMaxScaler((0, 1), clip=True)),
            ("classifier", SVC(kernel="rbf", C=8.0, gamma="scale", probability=True, random_state=42)),
        ]),
        "svm_c18_g06_weighted": Pipeline([
            ("scaler", MinMaxScaler((0, 1), clip=True)),
            ("classifier", SVC(kernel="rbf", C=18.0, gamma=0.60, class_weight=str_weights, probability=True, random_state=42)),
        ]),
        "svm_c25_g075_unweighted": Pipeline([
            ("scaler", MinMaxScaler((0, 1), clip=True)),
            ("classifier", SVC(kernel="rbf", C=25.0, gamma=0.75, probability=True, random_state=42)),
        ]),
        "svm_c32_g085_weighted": Pipeline([
            ("scaler", MinMaxScaler((0, 1), clip=True)),
            ("classifier", SVC(kernel="rbf", C=32.0, gamma=0.85, class_weight=str_weights, probability=True, random_state=42)),
        ]),
        "v3_multiscale_ensemble": Pipeline([
            ("scaler", MinMaxScaler((0, 1), clip=True)),
            ("classifier", VotingClassifier(
                estimators=[
                    ("svm_fine", SVC(kernel="rbf", C=26.0, gamma=0.78, class_weight=int_weights, probability=True, random_state=42)),
                    ("svm_mid", SVC(kernel="rbf", C=14.0, gamma="scale", probability=True, random_state=42)),
                    ("svm_bal", SVC(kernel="rbf", C=12.0, gamma=0.52, class_weight=int_weights, probability=True, random_state=42)),
                    ("hgb", HistGradientBoostingClassifier(max_iter=240, learning_rate=0.055, max_depth=6, l2_regularization=1.2, random_state=42)),
                    ("mlp", Pipeline([
                        ("std", StandardScaler()),
                        ("nn", MLPClassifier(hidden_layer_sizes=(160, 80), alpha=0.06, max_iter=600, early_stopping=True, random_state=42)),
                    ])),
                    ("et", ExtraTreesClassifier(n_estimators=350, max_features="sqrt", class_weight=int_weights, random_state=42, n_jobs=-1)),
                ],
                voting="soft",
                weights=[2.6, 2.2, 1.8, 1.6, 1.4, 1.1],
            )),
        ]),
    }

    best_name = None
    best_score = -1.0
    best_oof = None
    best_pipe = None

    for name, pipe in candidates.items():
        oof = cross_val_predict(pipe, X, y, cv=cv, n_jobs=-1)
        acc = accuracy_score(y, oof)
        f1m = f1_score(y, oof, labels=MOOD_LABELS, average="macro")
        _, recalls, _, _ = precision_recall_fscore_support(y, oof, labels=MOOD_LABELS)
        rec_map = {lbl: round(float(r) * 100, 2) for lbl, r in zip(MOOD_LABELS, recalls)}
        min_rec = min(recalls)
        combined = 0.45 * acc + 0.45 * f1m + 0.10 * min_rec
        print(f"  [{name:<25}] Acc={acc*100:.2f}% | F1-macro={f1m*100:.2f}% | MinRec={min_rec*100:.2f}% | Recalls={rec_map}")
        if combined > best_score:
            best_score = combined
            best_name = name
            best_oof = oof
            best_pipe = pipe

    print(f"\nWINNER: {best_name}")
    acc = float(accuracy_score(y, best_oof))
    f1m = float(f1_score(y, best_oof, labels=MOOD_LABELS, average="macro"))
    cm = confusion_matrix(y, best_oof, labels=MOOD_LABELS).tolist()
    prec, rec, f1s, sup = precision_recall_fscore_support(y, best_oof, labels=MOOD_LABELS)

    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)
    best_pipe.fit(X_tr, y_tr)
    y_te_pred = best_pipe.predict(X_te)
    te_acc = float(accuracy_score(y_te, y_te_pred))
    te_f1 = float(f1_score(y_te, y_te_pred, labels=MOOD_LABELS, average="macro"))
    te_cm = confusion_matrix(y_te, y_te_pred, labels=MOOD_LABELS).tolist()

    best_pipe.fit(X, y)
    sav_path = ARTIFACTS_DIR / "ksquare_mood_ensemble_v3.sav"
    joblib.dump(best_pipe, sav_path, compress=3)
    raw_bytes = sav_path.read_bytes()
    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    per_segment = []
    for idx, lbl in enumerate(MOOD_LABELS):
        total_i = int(sup[idx])
        correct_i = int(cm[idx][idx])
        per_segment.append({
            "mood_label": lbl,
            "total": total_i,
            "correct": correct_i,
            "wrong": total_i - correct_i,
            "error_rate_pct": round((total_i - correct_i) / max(1, total_i) * 100, 2),
            "precision": round(float(prec[idx]), 4),
            "recall": round(float(rec[idx]), 4),
            "f1_score": round(float(f1s[idx]), 4),
        })

    algo_label = "MULTISCALE_SVM_ENSEMBLE" if "ensemble" in best_name else "SVM_RBF_WEIGHTED_V3"
    meta = {
        "version": "v3.0.0",
        "file_name": sav_path.name,
        "algorithm_name": algo_label,
        "sklearn_version": sklearn.__version__,
        "accuracy": round(acc, 4),
        "f1_macro": round(f1m, 4),
        "test_80_20_accuracy": round(te_acc, 4),
        "test_80_20_f1_macro": round(te_f1, 4),
        "model_sha256": sha256,
        "file_size_bytes": len(raw_bytes),
        "classes": sorted(MOOD_LABELS),
        "confusion_matrix_json": {
            "labels": MOOD_LABELS,
            "matrix": cm,
            "cv10_oof_1600": cm,
            "test_80_20_320": te_cm,
        },
        "error_distribution_4_segments": per_segment,
    }
    meta_path = ARTIFACTS_DIR / "ksquare_mood_v3_metadata.json"
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved {sav_path.name} ({len(raw_bytes):,} bytes, sha256={sha256[:16]}...)")
    print(f"v3.0.0 Final 10-fold CV: Accuracy={acc*100:.2f}%, F1-macro={f1m*100:.2f}% | Holdout 80/20: Acc={te_acc*100:.2f}%, F1={te_f1*100:.2f}%")


if __name__ == "__main__":
    main()
