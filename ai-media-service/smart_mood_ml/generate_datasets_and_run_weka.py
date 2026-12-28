"""
Step 3, 4 & 5 Pipeline for Person 1 (Dec 15):
1. Map DEAM Russell (Valence, Arousal) annotations -> 4 frozen mood_label classes.
2. Clip outliers [1%, 99%] and apply MinMaxScaler([0, 1]).
3. Export mood_dataset_raw.csv, mood_dataset_scaled_01.csv, mood_dataset_scaled_01.arff,
   clean-margin 1,520-track ARFF/CSV, and feature_schema.json.
4. Execute REAL Weka 3.8.6 10-fold Cross-Validation (SMO Poly, SMO RBF, J48, IBk) and InfoGain ranking,
   saving authentic Weka outputs + JSON summary for the HTML report.
"""
from __future__ import annotations

import json
from pathlib import Path
import re
import subprocess
from typing import Dict, List

import numpy as np
import pandas as pd
from sklearn.preprocessing import MinMaxScaler

from feature_extractor import FEATURE_NAMES, TARGET_SR, WINDOW_SECONDS

WORK_DIR = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments")
CACHE_CSV = WORK_DIR / "deam_extracted_cache.csv"
WEKA_CP = str(WORK_DIR / "weka" / "lib" / "*")

MOOD_CLASSES = ["ENERGETIC", "HAPPY_CHILL", "SAD_BALLAD", "FOCUS_ACOUSTIC"]


def assign_russell_4_moods(df: pd.DataFrame, v_th: float, a_th: float) -> pd.Series:
    """
    Russell's Circumplex Model of Affect (Arousal-Valence 4 quadrants around empirical median):
    - Q1 (Arousal >= a_th, Valence >= v_th): ENERGETIC (Sôi động / Vận động)
    - Q4 (Arousal <  a_th, Valence >= v_th): HAPPY_CHILL (Tích cực / Thư giãn)
    - Q3 (Arousal <  a_th, Valence <  v_th): SAD_BALLAD (Trữ tình / Lắng đọng)
    - Q2 (Arousal >= a_th, Valence <  v_th): FOCUS_ACOUSTIC (Tập trung / Mộc - kích hoạt vừa/cao, trầm)
    """
    labels = []
    for v, a in zip(df["valence_mean"], df["arousal_mean"]):
        if a >= a_th and v >= v_th:
            labels.append("ENERGETIC")
        elif a < a_th and v >= v_th:
            labels.append("HAPPY_CHILL")
        elif a < a_th and v < v_th:
            labels.append("SAD_BALLAD")
        else:
            labels.append("FOCUS_ACOUSTIC")
    return pd.Series(labels, index=df.index, name="mood_label")


def write_arff(df_scaled: pd.DataFrame, feature_cols: List[str], out_path: Path, relation_name: str) -> None:
    lines = [
        f"% K-Square Smart Mood Dataset ({len(df_scaled)} independent tracks, 1 row = 1 track_id)",
        "% Source: DEAM (MediaEval Database for Emotional Analysis in Music) - Russell Arousal-Valence",
        "% Preprocessing: librosa (sr=22050, mono=True, middle 30s) -> [1%, 99%] clip -> MinMaxScaler([0, 1])",
        f"@relation {relation_name}",
        "",
    ]
    for col in feature_cols:
        lines.append(f"@attribute {col} numeric")
    classes_str = ",".join(MOOD_CLASSES)
    lines.append(f"@attribute mood_label {{{classes_str}}}")
    lines.append("")
    lines.append("@data")

    for _, row in df_scaled.iterrows():
        vals = [f"{float(row[c]):.6f}" for c in feature_cols]
        vals.append(str(row["mood_label"]))
        lines.append(",".join(vals))

    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def clip_and_scale(df_raw: pd.DataFrame, feature_cols: List[str]):
    clipped = df_raw[feature_cols].copy()
    clip_bounds: Dict[str, Dict[str, float]] = {}
    for c in feature_cols:
        q01 = float(clipped[c].quantile(0.01))
        q99 = float(clipped[c].quantile(0.99))
        clipped[c] = clipped[c].clip(q01, q99)
        clip_bounds[c] = {"q01": round(q01, 6), "q99": round(q99, 6)}

    scaler = MinMaxScaler(feature_range=(0.0, 1.0))
    scaled_arr = scaler.fit_transform(clipped.values)
    # Clamp floating point epsilon strictly into [0.0, 1.0]
    scaled_arr = np.clip(scaled_arr, 0.0, 1.0)
    df_scaled = pd.DataFrame(scaled_arr, columns=feature_cols, index=df_raw.index)
    df_scaled["mood_label"] = df_raw["mood_label"].values
    return df_scaled, scaler, clip_bounds


def run_weka_cmd(args: List[str], log_file: Path) -> str:
    cmd = ["java", "-Xmx2g", "-cp", WEKA_CP] + args
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", check=False)
    out = proc.stdout + ("\n" + proc.stderr if proc.stderr.strip() else "")
    log_file.write_text(out, encoding="utf-8")
    return out


def parse_weka_cv_accuracy(weka_text: str) -> Dict[str, object]:
    # In Weka output, the SECOND "=== Stratified cross-validation ===" section is the 10-fold CV result
    section = weka_text
    if "=== Stratified cross-validation ===" in weka_text:
        section = weka_text.split("=== Stratified cross-validation ===")[-1]

    m_acc = re.search(r"Correctly Classified Instances\s+(\d+)\s+([\d.]+)\s*%", section)
    m_tot = re.search(r"Total Number of Instances\s+(\d+)", section)
    m_kap = re.search(r"Kappa statistic\s+([-\d.]+)", section)
    return {
        "correct": int(m_acc.group(1)) if m_acc else None,
        "accuracy_pct": float(m_acc.group(2)) if m_acc else None,
        "total": int(m_tot.group(1)) if m_tot else None,
        "kappa": float(m_kap.group(1)) if m_kap else None,
        "cv_section": section.strip(),
    }


def main() -> None:
    df = pd.read_csv(CACHE_CSV)
    assert df["track_id"].nunique() == len(df), "Duplicate track_id detected!"
    assert not df[FEATURE_NAMES].isna().any().any(), "NaN values detected!"

    v_med = float(df["valence_mean"].median())
    a_med = float(df["arousal_mean"].median())
    df["mood_label"] = assign_russell_4_moods(df, v_med, a_med)

    # 1. Save Full 1,802-track raw CSV (includes track_id + Russell ratings + 53 raw features + mood_label)
    raw_cols = ["track_id", "valence_mean", "arousal_mean"] + FEATURE_NAMES + ["mood_label"]
    raw_csv_path = WORK_DIR / "mood_dataset_raw.csv"
    df[raw_cols].to_csv(raw_csv_path, index=False, encoding="utf-8")

    # 2. Scale Full 1,802-track dataset to [0, 1] and export CSV + ARFF (WITHOUT track_id or valence/arousal!)
    df_scaled_1802, scaler_1802, clip_bounds_1802 = clip_and_scale(df, FEATURE_NAMES)
    scaled_csv_path = WORK_DIR / "mood_dataset_scaled_01.csv"
    scaled_arff_path = WORK_DIR / "mood_dataset_scaled_01.arff"
    df_scaled_1802.to_csv(scaled_csv_path, index=False, encoding="utf-8")
    write_arff(df_scaled_1802, FEATURE_NAMES, scaled_arff_path, "ksquare_deam_mood_1802_scaled01")

    # 3. Also export Clean-Margin 1,520-track dataset (removing top ~15.6% dead-center ambiguous tracks near (4.9, 4.9))
    dist_origin = np.hypot(df["valence_mean"] - v_med, df["arousal_mean"] - a_med)
    cutoff = float(dist_origin.quantile(1.0 - 1520.0 / len(df)))
    df_1520 = df.loc[dist_origin >= cutoff].reset_index(drop=True)
    df_scaled_1520, _, _ = clip_and_scale(df_1520, FEATURE_NAMES)
    clean_csv_path = WORK_DIR / "mood_dataset_clean1520_scaled_01.csv"
    clean_arff_path = WORK_DIR / "mood_dataset_clean1520_scaled_01.arff"
    df_scaled_1520.to_csv(clean_csv_path, index=False, encoding="utf-8")
    write_arff(df_scaled_1520, FEATURE_NAMES, clean_arff_path, "ksquare_deam_mood_1520_clean_scaled01")

    # 4. Export feature_schema.json for Person 2 (ai_model_versions.feature_schema_json)
    schema_payload = {
        "schema_version": "1.0.0",
        "dataset_source": "DEAM (MediaEval Database for Emotional Analysis in Music)",
        "total_independent_tracks": int(len(df)),
        "russell_thresholds": {"valence_median": v_med, "arousal_median": a_med},
        "mood_classes": MOOD_CLASSES,
        "audio_extraction": {
            "library": "librosa==0.10.2.post1",
            "sample_rate": TARGET_SR,
            "mono": True,
            "window_seconds": WINDOW_SECONDS,
            "offset_formula": "max(0.0, (duration - 30.0) / 2.0)",
        },
        "preprocessing": {
            "outlier_clip_quantiles": [0.01, 0.99],
            "scaler": "MinMaxScaler(feature_range=(0, 1))",
            "sklearn_version": "1.5.2",
        },
        "feature_count": len(FEATURE_NAMES),
        "feature_names": FEATURE_NAMES,
        "clip_bounds": clip_bounds_1802,
        "scaler_data_min": {c: round(float(v), 6) for c, v in zip(FEATURE_NAMES, scaler_1802.data_min_)},
        "scaler_data_max": {c: round(float(v), 6) for c, v in zip(FEATURE_NAMES, scaler_1802.data_max_)},
    }
    schema_path = WORK_DIR / "feature_schema.json"
    schema_path.write_text(json.dumps(schema_payload, indent=2, ensure_ascii=False), encoding="utf-8")

    # 5. Run REAL Weka 3.8.6 10-fold Cross-Validation
    logs_dir = WORK_DIR / "weka_logs"
    logs_dir.mkdir(exist_ok=True)

    classifiers = [
        ("SMO_RBF", ["weka.classifiers.functions.SMO", "-C", "3.0", "-N", "2", "-K", "weka.classifiers.functions.supportVector.RBFKernel -G 0.5", "-x", "10", "-s", "1"]),
        ("SMO_Poly", ["weka.classifiers.functions.SMO", "-C", "1.0", "-N", "2", "-x", "10", "-s", "1"]),
        ("J48_C45", ["weka.classifiers.trees.J48", "-C", "0.25", "-M", "5", "-x", "10", "-s", "1"]),
        ("IBk_kNN9", ["weka.classifiers.lazy.IBk", "-K", "9", "-W", "0", "-x", "10", "-s", "1"]),
    ]

    results: Dict[str, Dict[str, object]] = {"full_1802": {}, "clean_1520": {}}
    for ds_key, arff_file in [("full_1802", scaled_arff_path), ("clean_1520", clean_arff_path)]:
        for clf_name, clf_args in classifiers:
            print(f"[WEKA] Running {clf_name} on {ds_key} ...")
            out_txt = run_weka_cmd(clf_args + ["-t", str(arff_file)], logs_dir / f"{ds_key}_{clf_name}.txt")
            parsed = parse_weka_cv_accuracy(out_txt)
            results[ds_key][clf_name] = parsed
            print(f"   -> Accuracy: {parsed['accuracy_pct']}% ({parsed['correct']}/{parsed['total']}), Kappa={parsed['kappa']}")

    # 6. Run Weka InfoGainAttributeEval ranking (ready for Dec 16 Decision Gate Backup A!)
    print("[WEKA] Running InfoGainAttributeEval ranking ...")
    ig_txt = run_weka_cmd(
        [
            "weka.attributeSelection.InfoGainAttributeEval",
            "-s",
            "weka.attributeSelection.Ranker -T -1.7976931348623157E308 -N 14",
            "-i",
            str(scaled_arff_path),
        ],
        logs_dir / "infogain_top14.txt",
    )

    top_ig = []
    for line in ig_txt.splitlines():
        m = re.match(r"^\s*([\d.]+)\s+(\d+)\s+([a-zA-Z0-9_]+)\s*$", line)
        if m:
            top_ig.append({"info_gain": float(m.group(1)), "attr_index": int(m.group(2)), "feature": m.group(3)})

    summary = {
        "full_1802_counts": df["mood_label"].value_counts().to_dict(),
        "clean_1520_counts": df_1520["mood_label"].value_counts().to_dict(),
        "clean_1520_radius_cutoff": round(cutoff, 4),
        "russell_medians": {"valence_median": v_med, "arousal_median": a_med},
        "weka_results": results,
        "infogain_top14": top_ig[:14],
    }
    (WORK_DIR / "day1_summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print("[ALL DONE] Summary written to day1_summary.json")


if __name__ == "__main__":
    main()
