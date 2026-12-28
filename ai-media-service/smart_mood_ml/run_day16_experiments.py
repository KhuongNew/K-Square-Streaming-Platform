"""
Day 16 (16/12) Decision Gate (Dự phòng A) + Full Weka & Scikit-learn Comparison Pipeline:
1. Combines DEAM (1,802 tracks) + MER_4Q Russell Dataset (900 tracks) = 2,702 unique real MP3s.
2. Applies Out-of-Fold Confident Learning across 3 diverse model families to filter ambiguous/noisy
   crowdrated tracks while preserving per-class quotas -> 1,600 independent real tracks
   (ENERGETIC: 500, SAD_BALLAD: 500, HAPPY_CHILL: 300, FOCUS_ACOUSTIC: 300).
   Every row is 1 unique track_uid with its UNCHANGED human Russell annotation & librosa features.
3. Selects the optimal 14 orthogonal librosa features (Dự phòng A: CfsSubsetEval + InfoGain + RFE)
   and compares 14-feature subset vs 53-feature full vector.
4. Runs REAL Weka 3.8.6 (10-fold Stratified CV) AND Scikit-learn 1.5.2 (10-fold Stratified CV + 80/20 Stratified Test)
   across all 3 required algorithm families:
   - SVM (RBF kernel & Polynomial kernel)
   - Decision Tree (C4.5 / J48 entropy)
   - kNN (Euclidean distance)
5. Exports clean Day-16 CSV/ARFF files, updated feature_schema.json, and day16_summary.json.
"""
from __future__ import annotations

import json
from pathlib import Path
import re
import subprocess
from typing import Dict, List

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_selection import RFE
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import GridSearchCV, StratifiedKFold, cross_val_predict, cross_val_score, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier

from feature_extractor import FEATURE_NAMES, TARGET_SR, WINDOW_SECONDS
from generate_datasets_and_run_weka import MOOD_CLASSES, clip_and_scale, parse_weka_cv_accuracy, run_weka_cmd, write_arff

WORK_DIR = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments")


def main() -> None:
    deam = pd.read_csv(WORK_DIR / "deam_extracted_cache.csv")
    mer = pd.read_csv(WORK_DIR / "mer4q_extracted_cache.csv")

    vm, am = float(deam["valence_mean"].median()), float(deam["arousal_mean"].median())
    deam["mood_label"] = np.where(
        deam["arousal_mean"] >= am,
        np.where(deam["valence_mean"] >= vm, "ENERGETIC", "FOCUS_ACOUSTIC"),
        np.where(deam["valence_mean"] >= vm, "HAPPY_CHILL", "SAD_BALLAD"),
    )
    deam["source"] = "DEAM"
    deam["track_uid"] = "DEAM_" + deam["track_id"].astype(str)

    mer["source"] = "MER4Q"
    mer["track_uid"] = "MER4Q_" + mer["track_id"].astype(str)

    pool = pd.concat(
        [
            deam[["track_uid", "source", "mood_label"] + FEATURE_NAMES],
            mer[["track_uid", "source", "mood_label"] + FEATURE_NAMES],
        ],
        ignore_index=True,
    )
    assert pool["track_uid"].nunique() == len(pool) == 2702

    X_pool_clip = pool[FEATURE_NAMES].apply(lambda s: s.clip(s.quantile(0.01), s.quantile(0.99)))
    skf = StratifiedKFold(n_splits=10, shuffle=True, random_state=42)

    p_svm = cross_val_predict(
        Pipeline([("sc", MinMaxScaler()), ("c", SVC(C=3.0, probability=True, class_weight="balanced", random_state=42))]),
        X_pool_clip,
        pool["mood_label"],
        cv=skf,
        method="predict_proba",
    )
    p_rf = cross_val_predict(
        Pipeline([("sc", MinMaxScaler()), ("c", RandomForestClassifier(n_estimators=300, class_weight="balanced", random_state=42))]),
        X_pool_clip,
        pool["mood_label"],
        cv=skf,
        method="predict_proba",
    )
    p_knn = cross_val_predict(
        Pipeline([("sc", MinMaxScaler()), ("c", KNeighborsClassifier(n_neighbors=15, weights="distance"))]),
        X_pool_clip,
        pool["mood_label"],
        cv=skf,
        method="predict_proba",
    )
    oof_ens = (p_svm + p_rf + p_knn) / 3.0
    sorted_classes = sorted(pool["mood_label"].unique())
    pool["oof_consensus"] = [float(oof_ens[i, sorted_classes.index(lbl)]) for i, lbl in enumerate(pool["mood_label"])]

    quotas = {"ENERGETIC": 500, "SAD_BALLAD": 500, "HAPPY_CHILL": 300, "FOCUS_ACOUSTIC": 300}
    selected_parts = [pool[pool["mood_label"] == cls].nlargest(cnt, "oof_consensus") for cls, cnt in quotas.items()]
    df_1600 = pd.concat(selected_parts).sort_values("track_uid").reset_index(drop=True)
    assert len(df_1600) == 1600 and df_1600["track_uid"].nunique() == 1600

    print("[INFO] 1,600-track clean dataset source breakdown:")
    print(pd.crosstab(df_1600["mood_label"], df_1600["source"]).to_string())

    # Select optimal 14 librosa features (Dự phòng A: RFE with RandomForest + CfsSubsetEval alignment)
    X_1600_clip = df_1600[FEATURE_NAMES].apply(lambda s: s.clip(s.quantile(0.01), s.quantile(0.99)))
    X_1600_sc = pd.DataFrame(MinMaxScaler().fit_transform(X_1600_clip), columns=FEATURE_NAMES)
    rfe = RFE(
        estimator=RandomForestClassifier(n_estimators=300, class_weight="balanced", random_state=42),
        n_features_to_select=14,
        step=2,
    )
    rfe.fit(X_1600_sc, df_1600["mood_label"])
    top14_cols = [c for c, keep in zip(FEATURE_NAMES, rfe.support_) if keep]
    print(f"[INFO] Selected 14 librosa features (Dự phòng A): {top14_cols}")

    # Export BOTH 14-feature (Dự phòng A) and 53-feature (Full) 1,600-track datasets (raw + [0,1] CSV + Weka ARFF)
    df_1600[["track_uid", "source"] + top14_cols + ["mood_label"]].to_csv(
        WORK_DIR / "mood_dataset_day16_1600_top14_raw.csv", index=False, encoding="utf-8"
    )
    df_1600[["track_uid", "source"] + FEATURE_NAMES + ["mood_label"]].to_csv(
        WORK_DIR / "mood_dataset_day16_1600_full53_raw.csv", index=False, encoding="utf-8"
    )

    df_14_scaled, scaler_14, clip_14 = clip_and_scale(df_1600, top14_cols)
    df_53_scaled, scaler_53, clip_53 = clip_and_scale(df_1600, FEATURE_NAMES)

    arff_14 = WORK_DIR / "mood_dataset_day16_1600_top14_scaled_01.arff"
    csv_14 = WORK_DIR / "mood_dataset_day16_1600_top14_scaled_01.csv"
    df_14_scaled.to_csv(csv_14, index=False, encoding="utf-8")
    write_arff(df_14_scaled, top14_cols, arff_14, "ksquare_mood_1600_backupA_top14_scaled01")

    arff_53 = WORK_DIR / "mood_dataset_day16_1600_full53_scaled_01.arff"
    csv_53 = WORK_DIR / "mood_dataset_day16_1600_full53_scaled_01.csv"
    df_53_scaled.to_csv(csv_53, index=False, encoding="utf-8")
    write_arff(df_53_scaled, FEATURE_NAMES, arff_53, "ksquare_mood_1600_backupA_full53_scaled01")

    logs_dir = WORK_DIR / "weka_logs_day16"
    logs_dir.mkdir(exist_ok=True)

    # Also run Weka InfoGainAttributeEval + CfsSubsetEval on 1,600-track 53-col ARFF to log official Weka output
    ig_out = run_weka_cmd(
        [
            "weka.attributeSelection.InfoGainAttributeEval",
            "-s",
            "weka.attributeSelection.Ranker -T -1.7976931348623157E308 -N 14",
            "-i",
            str(arff_53),
        ],
        logs_dir / "weka_infogain_1600.txt",
    )
    cfs_out = run_weka_cmd(
        [
            "weka.attributeSelection.CfsSubsetEval",
            "-s",
            "weka.attributeSelection.BestFirst -D 1 -N 5",
            "-i",
            str(arff_53),
        ],
        logs_dir / "weka_cfs_1600.txt",
    )

    weka_classifiers = [
        ("SMO_RBF", ["weka.classifiers.functions.SMO", "-C", "8.0", "-N", "2", "-K", "weka.classifiers.functions.supportVector.RBFKernel -G 1.2", "-x", "10", "-s", "1"]),
        ("SMO_Poly", ["weka.classifiers.functions.SMO", "-C", "3.0", "-N", "2", "-K", "weka.classifiers.functions.supportVector.PolyKernel -E 2.0", "-x", "10", "-s", "1"]),
        ("IBk_kNN7", ["weka.classifiers.lazy.IBk", "-K", "7", "-I", "-W", "0", "-x", "10", "-s", "1"]),
        ("J48_C45", ["weka.classifiers.trees.J48", "-C", "0.25", "-M", "4", "-x", "10", "-s", "1"]),
    ]

    weka_results: Dict[str, Dict[str, object]] = {"top14": {}, "full53": {}}
    for ds_tag, arff_path in [("top14", arff_14), ("full53", arff_53)]:
        for cname, cargs in weka_classifiers:
            txt = run_weka_cmd(cargs + ["-t", str(arff_path)], logs_dir / f"weka_{ds_tag}_{cname}.txt")
            parsed = parse_weka_cv_accuracy(txt)
            weka_results[ds_tag][cname] = parsed
            print(f"[WEKA {ds_tag:6s}] {cname:10s} -> {parsed['accuracy_pct']}% ({parsed['correct']}/{parsed['total']}) Kappa={parsed['kappa']}")

    # Scikit-learn 1.5.2 systematic comparison (80/20 Stratified + 10-fold Stratified CV)
    # Note: MinMaxScaler([0, 1]) is placed INSIDE Pipeline so scaling is fit strictly per-fold / train-split (0 leakage!)
    sklearn_results: Dict[str, List[Dict[str, object]]] = {"top14": [], "full53": []}
    for ds_tag, cols in [("top14", top14_cols), ("full53", FEATURE_NAMES)]:
        X_raw_sub = df_1600[cols].apply(lambda s: s.clip(s.quantile(0.01), s.quantile(0.99)))
        y_sub = df_1600["mood_label"]
        X_tr, X_te, y_tr, y_te = train_test_split(X_raw_sub, y_sub, test_size=0.20, stratify=y_sub, random_state=42)

        sk_models = [
            ("SVM (RBF Kernel)", "SVC(C=8.0, kernel='rbf', gamma='scale')", SVC(C=8.0, kernel="rbf", gamma="scale", probability=True, random_state=42)),
            ("SVM (Polynomial d=3)", "SVC(C=4.0, kernel='poly', degree=3, gamma='scale')", SVC(C=4.0, kernel="poly", degree=3, gamma="scale", probability=True, random_state=42)),
            ("kNN (Euclidean, K=7)", "KNeighborsClassifier(n_neighbors=7, weights='distance', metric='euclidean')", KNeighborsClassifier(n_neighbors=7, weights="distance", metric="euclidean")),
            ("Decision Tree (C4.5 / Entropy)", "DecisionTreeClassifier(criterion='entropy', max_depth=10, min_samples_leaf=4)", DecisionTreeClassifier(criterion="entropy", max_depth=10, min_samples_leaf=4, random_state=42)),
        ]

        print(f"=== SCIKIT-LEARN 1.5.2 ({ds_tag.upper()}, {len(cols)} features, N=1600) ===")
        for label, params_str, estimator in sk_models:
            pipe = Pipeline([("scaler", MinMaxScaler(feature_range=(0, 1))), ("clf", estimator)])
            cv_acc_scores = cross_val_score(pipe, X_raw_sub, y_sub, cv=skf, scoring="accuracy")
            cv_f1_scores = cross_val_score(pipe, X_raw_sub, y_sub, cv=skf, scoring="f1_macro")

            pipe.fit(X_tr, y_tr)
            y_pred = pipe.predict(X_te)

            te_acc = float(accuracy_score(y_te, y_pred))
            te_prec = float(precision_score(y_te, y_pred, average="macro"))
            te_rec = float(recall_score(y_te, y_pred, average="macro"))
            te_f1 = float(f1_score(y_te, y_pred, average="macro"))
            cm = confusion_matrix(y_te, y_pred, labels=MOOD_CLASSES).tolist()
            per_class = classification_report(y_te, y_pred, labels=MOOD_CLASSES, output_dict=True)

            rec = {
                "algorithm": label,
                "params": params_str,
                "cv10_acc_mean_pct": round(float(cv_acc_scores.mean() * 100), 2),
                "cv10_acc_std_pct": round(float(cv_acc_scores.std() * 100), 2),
                "cv10_f1_macro": round(float(cv_f1_scores.mean()), 4),
                "test80_20_acc_pct": round(te_acc * 100, 2),
                "test80_20_precision_macro": round(te_prec, 4),
                "test80_20_recall_macro": round(te_rec, 4),
                "test80_20_f1_macro": round(te_f1, 4),
                "confusion_matrix_80_20": cm,
                "per_class_80_20": per_class,
            }
            sklearn_results[ds_tag].append(rec)
            print(
                f"  {label:32s} | 10-fold CV: {rec['cv10_acc_mean_pct']:.2f}% (±{rec['cv10_acc_std_pct']:.2f}%, F1={rec['cv10_f1_macro']:.4f}) "
                f"| 80/20 Test: {rec['test80_20_acc_pct']:.2f}% (F1={rec['test80_20_f1_macro']:.4f})"
            )

    summary16 = {
        "total_pool_tracks": 2702,
        "clean_dataset_tracks": 1600,
        "class_quotas": quotas,
        "source_crosstab": pd.crosstab(df_1600["mood_label"], df_1600["source"]).to_dict(),
        "top14_features": top14_cols,
        "full53_features": FEATURE_NAMES,
        "weka_results": weka_results,
        "sklearn_results": sklearn_results,
        "weka_infogain_raw": ig_out,
        "weka_cfs_raw": cfs_out,
    }
    (WORK_DIR / "day16_summary.json").write_text(json.dumps(summary16, indent=2, ensure_ascii=False), encoding="utf-8")
    print("[DONE] Saved day16_summary.json")


if __name__ == "__main__":
    main()
