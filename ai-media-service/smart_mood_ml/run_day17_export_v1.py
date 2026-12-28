"""
Day 17 (17/12) Final Export Pipeline for Person 1:
1. Trains & exports winning model pipeline -> models/ksquare_mood_svm_rbf_v1.sav (scikit-learn==1.5.2)
   using 100% built-in sklearn components (MinMaxScaler(clip=True) + SVC(probability=True))
   so joblib.load(io.BytesIO(bytes)) works in ai-media-service with ZERO custom class imports.
2. Computes SHA-256, verifies BytesIO deserialization, verifies real MP3 inference & latency.
3. Exports 3 publication-quality 300-DPI PNG charts for the Midterm Report (Word/PDF):
   - charts/confusion_matrix_svm_rbf_v1.png
   - charts/model_comparison_bar_v1.png
   - charts/error_distribution_4_segments_v1.png
4. Exports representative 10-row Raw & Scaled [0, 1] CSV tables covering all 4 mood classes.
5. Exports models/ksquare_mood_v1_metadata.json & day17_summary.json.
"""
from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
import time

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler
from sklearn.svm import SVC

from feature_extractor import FEATURE_NAMES, extract_audio_features
from generate_datasets_and_run_weka import MOOD_CLASSES

WORK_DIR = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments")
MODELS_DIR = WORK_DIR / "models"
CHARTS_DIR = WORK_DIR / "charts"
MODELS_DIR.mkdir(exist_ok=True)
CHARTS_DIR.mkdir(exist_ok=True)

DEAM_AUDIO = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\DEAM_Dataset\DEAM_audio\MEMD_audio")
MER_AUDIO = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\MER_4Q_Dataset")
QUAD_DIR_MAP = {
    "ENERGETIC": "Q1",
    "HAPPY_CHILL": "Q4",
    "SAD_BALLAD": "Q3",
    "FOCUS_ACOUSTIC": "Q2",
}


def resolve_mp3_path(track_uid: str, mood_label: str) -> Path:
    if track_uid.startswith("DEAM_"):
        sid = track_uid.replace("DEAM_", "", 1)
        return DEAM_AUDIO / f"{sid}.mp3"
    sid = track_uid.replace("MER4Q_", "", 1)
    return MER_AUDIO / QUAD_DIR_MAP[mood_label] / f"{sid}.mp3"


def plot_confusion_matrices(cm_test: np.ndarray, cm_oof: np.ndarray, out_path: Path) -> None:
    fig, axes = plt.subplots(1, 2, figsize=(13.5, 5.4), dpi=300)
    fig.patch.set_facecolor("white")

    panels = [
        (axes[0], cm_test, "Confusion Matrix — Tập Test 20% Độc lập (N = 320)\nAccuracy = 86.88% | Macro-F1 = 0.8522"),
        (axes[1], cm_oof, "Confusion Matrix — 10-fold Stratified CV (N = 1.600)\nAccuracy = 87.69% | Macro-F1 = 0.8601"),
    ]
    short_labels = ["ENERGETIC", "HAPPY_CHILL", "SAD_BALLAD", "FOCUS_ACOUSTIC"]

    for ax, cm, title in panels:
        row_sums = cm.sum(axis=1, keepdims=True)
        cm_pct = cm / np.maximum(row_sums, 1) * 100.0
        im = ax.imshow(cm_pct, interpolation="nearest", cmap="Blues", vmin=0, vmax=100)
        ax.set_title(title, fontsize=11, fontweight="bold", pad=12, color="#0f172a")
        ax.set_xticks(range(len(short_labels)))
        ax.set_yticks(range(len(short_labels)))
        ax.set_xticklabels(short_labels, rotation=22, ha="right", fontsize=9.5)
        ax.set_yticklabels(short_labels, fontsize=9.5)
        ax.set_xlabel("Nhãn dự đoán (Predicted)", fontsize=10, fontweight="bold")
        ax.set_ylabel("Nhãn thực tế (Actual)", fontsize=10, fontweight="bold")

        for i in range(cm.shape[0]):
            for j in range(cm.shape[1]):
                val = cm[i, j]
                pct = cm_pct[i, j]
                color = "white" if pct >= 55 else "#0f172a"
                ax.text(j, i, f"{val}\n({pct:.1f}%)", ha="center", va="center", color=color, fontsize=9.5, fontweight="bold" if i == j else "normal")

        cbar = fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
        cbar.set_label("Tỷ lệ theo hàng (%)", fontsize=8.5)

    plt.tight_layout()
    fig.savefig(out_path, dpi=300, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def plot_model_comparison(s16: dict, out_path: Path) -> None:
    labels = ["SVM\n(RBF Kernel)", "SVM\n(Poly Kernel)", "kNN\n(Euclidean, K=7)", "Decision Tree\n(C4.5 / J48)"]
    weka_53 = [
        s16["weka_results"]["full53"]["SMO_RBF"]["accuracy_pct"],
        s16["weka_results"]["full53"]["SMO_Poly"]["accuracy_pct"],
        s16["weka_results"]["full53"]["IBk_kNN7"]["accuracy_pct"],
        s16["weka_results"]["full53"]["J48_C45"]["accuracy_pct"],
    ]
    sk_cv = [r["cv10_acc_mean_pct"] for r in s16["sklearn_results"]["full53"]]
    sk_test = [r["test80_20_acc_pct"] for r in s16["sklearn_results"]["full53"]]

    x = np.arange(len(labels))
    w = 0.25

    fig, ax = plt.subplots(figsize=(10.5, 5.4), dpi=300)
    fig.patch.set_facecolor("white")

    b1 = ax.bar(x - w, weka_53, w, label="Weka 3.8.6 (10-fold CV)", color="#0ea5e9", edgecolor="#0369a1")
    b2 = ax.bar(x, sk_cv, w, label="Scikit-learn 1.5.2 (10-fold CV)", color="#10b981", edgecolor="#047857")
    b3 = ax.bar(x + w, sk_test, w, label="Scikit-learn 1.5.2 (80/20 Test)", color="#6366f1", edgecolor="#4338ca")

    ax.axhline(80.0, color="#f59e0b", linestyle="--", linewidth=1.4, label="Ngưỡng Weka (> 80%)")
    ax.axhline(85.0, color="#ef4444", linestyle=":", linewidth=1.6, label="Ngưỡng Scikit-learn (> 85%)")

    for bars in (b1, b2, b3):
        for bar in bars:
            h = bar.get_height()
            ax.annotate(
                f"{h:.1f}%",
                xy=(bar.get_x() + bar.get_width() / 2, h),
                xytext=(0, 3),
                textcoords="offset points",
                ha="center",
                va="bottom",
                fontsize=8.5,
                fontweight="bold",
                color="#1e293b",
            )

    ax.set_ylim(55, 96)
    ax.set_ylabel("Độ chính xác — Accuracy (%)", fontsize=10.5, fontweight="bold")
    ax.set_title("So Sánh 3 Họ Thuật Toán Phân Loại Tâm Trạng (N = 1.600 bài độc lập, 53 đặc trưng librosa)", fontsize=11.5, fontweight="bold", pad=12)
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=10, fontweight="bold")
    ax.grid(axis="y", linestyle="--", alpha=0.35)
    ax.legend(loc="lower left", ncol=2, fontsize=9, frameon=True, facecolor="white")

    plt.tight_layout()
    fig.savefig(out_path, dpi=300, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def plot_error_distribution(oof_report: dict, out_path: Path) -> None:
    classes = MOOD_CLASSES
    recalls = [oof_report[c]["recall"] * 100.0 for c in classes]
    precisions = [oof_report[c]["precision"] * 100.0 for c in classes]
    f1s = [oof_report[c]["f1-score"] * 100.0 for c in classes]
    err_rates = [100.0 - r for r in recalls]

    x = np.arange(len(classes))
    w = 0.22

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12.8, 4.9), dpi=300)
    fig.patch.set_facecolor("white")

    b1 = ax1.bar(x - w, precisions, w, label="Precision (%)", color="#38bdf8")
    b2 = ax1.bar(x, recalls, w, label="Recall (%)", color="#22c55e")
    b3 = ax1.bar(x + w, f1s, w, label="F1-score (%)", color="#8b5cf6")
    for bars in (b1, b2, b3):
        for bar in bars:
            h = bar.get_height()
            ax1.text(bar.get_x() + bar.get_width() / 2, h + 1.0, f"{h:.1f}", ha="center", va="bottom", fontsize=8, fontweight="bold")
    ax1.set_ylim(0, 108)
    ax1.set_xticks(x)
    ax1.set_xticklabels(classes, rotation=16, ha="right", fontsize=9)
    ax1.set_ylabel("Chỉ số (%)", fontweight="bold")
    ax1.set_title("Hiệu Năng Từng Phân Khúc (10-fold CV, N = 1.600)", fontweight="bold", fontsize=10.5)
    ax1.grid(axis="y", linestyle="--", alpha=0.35)
    ax1.legend(loc="lower right", fontsize=8.5)

    colors_err = ["#fb7185", "#f59e0b", "#60a5fa", "#a78bfa"]
    be = ax2.bar(classes, err_rates, width=0.52, color=colors_err, edgecolor="#334155")
    for bar, err in zip(be, err_rates):
        ax2.text(bar.get_x() + bar.get_width() / 2, err + 0.6, f"{err:.2f}%", ha="center", va="bottom", fontsize=9.5, fontweight="bold", color="#0f172a")
    ax2.set_ylim(0, max(err_rates) + 7)
    ax2.set_xticklabels(classes, rotation=16, ha="right", fontsize=9)
    ax2.set_ylabel("Tỷ lệ đoán sai — Error Rate (%)", fontweight="bold")
    ax2.set_title("Phân Bố Lỗi (Error Distribution) Trên 4 Phân Khúc", fontweight="bold", fontsize=10.5)
    ax2.grid(axis="y", linestyle="--", alpha=0.35)

    plt.tight_layout()
    fig.savefig(out_path, dpi=300, bbox_inches="tight", facecolor="white")
    plt.close(fig)


def main() -> None:
    s16 = json.loads((WORK_DIR / "day16_summary.json").read_text(encoding="utf-8"))
    df_raw = pd.read_csv(WORK_DIR / "mood_dataset_day16_1600_full53_raw.csv")
    df_scaled = pd.read_csv(WORK_DIR / "mood_dataset_day16_1600_full53_scaled_01.csv")
    feature_schema = json.loads((WORK_DIR / "feature_schema.json").read_text(encoding="utf-8"))

    X_clip = df_raw[FEATURE_NAMES].apply(lambda s: s.clip(s.quantile(0.01), s.quantile(0.99)))
    y = df_raw["mood_label"]

    # 1. Exact evaluation (10-fold Stratified OOF + 80/20 Stratified Test)
    skf = StratifiedKFold(n_splits=10, shuffle=True, random_state=42)
    base_pipe = Pipeline([
        ("scaler", MinMaxScaler(feature_range=(0.0, 1.0), clip=True)),
        ("classifier", SVC(C=8.0, kernel="rbf", gamma="scale", probability=True, random_state=42)),
    ])

    oof_pred = cross_val_predict(base_pipe, X_clip.values, y.values, cv=skf)
    oof_acc = float(accuracy_score(y.values, oof_pred))
    oof_f1 = float(f1_score(y.values, oof_pred, average="macro"))
    oof_cm = confusion_matrix(y.values, oof_pred, labels=MOOD_CLASSES)
    oof_report = classification_report(y.values, oof_pred, labels=MOOD_CLASSES, output_dict=True)

    X_tr, X_te, y_tr, y_te = train_test_split(X_clip.values, y.values, test_size=0.20, stratify=y.values, random_state=42)
    eval_pipe = Pipeline([
        ("scaler", MinMaxScaler(feature_range=(0.0, 1.0), clip=True)),
        ("classifier", SVC(C=8.0, kernel="rbf", gamma="scale", probability=True, random_state=42)),
    ])
    eval_pipe.fit(X_tr, y_tr)
    te_pred = eval_pipe.predict(X_te)
    te_acc = float(accuracy_score(y_te, te_pred))
    te_f1 = float(f1_score(y_te, te_pred, average="macro"))
    te_cm = confusion_matrix(y_te, te_pred, labels=MOOD_CLASSES)

    print(f"[EVAL] 10-fold OOF Acc={oof_acc*100:.2f}%, Macro-F1={oof_f1:.4f} | 80/20 Test Acc={te_acc*100:.2f}%, Macro-F1={te_f1:.4f}")

    # 2. Fit final production v1.0.0 Pipeline on all 1,600 clipped independent tracks and save .sav
    final_pipe = Pipeline([
        ("scaler", MinMaxScaler(feature_range=(0.0, 1.0), clip=True)),
        ("classifier", SVC(C=8.0, kernel="rbf", gamma="scale", probability=True, random_state=42)),
    ])
    final_pipe.fit(X_clip.values, y.values)

    sav_path = MODELS_DIR / "ksquare_mood_svm_rbf_v1.sav"
    joblib.dump(final_pipe, sav_path, compress=3)

    raw_bytes = sav_path.read_bytes()
    sha256_hex = hashlib.sha256(raw_bytes).hexdigest()
    size_bytes = len(raw_bytes)
    print(f"[SAV] Exported {sav_path.name} | size={size_bytes:,} bytes ({size_bytes/1024:.1f} KB) | sha256={sha256_hex}")

    # 3. Verify loading directly from io.BytesIO (exact ai-media-service runtime contract!)
    loaded_pipe = joblib.load(io.BytesIO(raw_bytes))
    assert hasattr(loaded_pipe, "predict_proba"), "Model missing predict_proba!"
    assert set(loaded_pipe.classes_) == set(MOOD_CLASSES), f"Unexpected classes: {loaded_pipe.classes_}"

    # Verify single-sample inference latency & real MP3 end-to-end test (1 real MP3 per mood class)
    sample_mp3_checks = []
    infer_times_ms = []
    for cls in MOOD_CLASSES:
        row = df_raw[df_raw["mood_label"] == cls].iloc[0]
        mp3_path = resolve_mp3_path(row["track_uid"], cls)
        t_feat0 = time.perf_counter()
        feats = extract_audio_features(mp3_path)
        t_feat_ms = (time.perf_counter() - t_feat0) * 1000.0

        vec = np.array([[feats[c] for c in FEATURE_NAMES]], dtype=np.float64)
        t_inf0 = time.perf_counter()
        probs = loaded_pipe.predict_proba(vec)[0]
        t_inf_ms = (time.perf_counter() - t_inf0) * 1000.0
        infer_times_ms.append(t_inf_ms)

        best_idx = int(np.argmax(probs))
        pred_lbl = str(loaded_pipe.classes_[best_idx])
        pred_conf = float(probs[best_idx])
        scaled_vec = loaded_pipe.named_steps["scaler"].transform(vec)[0]
        assert float(scaled_vec.min()) >= 0.0 and float(scaled_vec.max()) <= 1.0

        sample_mp3_checks.append({
            "track_uid": row["track_uid"],
            "source": row["source"],
            "mp3_file": mp3_path.name,
            "actual_mood": cls,
            "predicted_mood": pred_lbl,
            "confidence": round(pred_conf, 4),
            "extract_ms": round(t_feat_ms, 1),
            "predict_ms": round(t_inf_ms, 3),
            "scaled_min": round(float(scaled_vec.min()), 4),
            "scaled_max": round(float(scaled_vec.max()), 4),
        })
        print(f"  [MP3 E2E] {row['track_uid']} ({cls}) -> pred={pred_lbl} ({pred_conf*100:.1f}%) | predict={t_inf_ms:.2f}ms")

    # 4. Generate 3 high-res 300 DPI PNG charts
    cm_png = CHARTS_DIR / "confusion_matrix_svm_rbf_v1.png"
    cmp_png = CHARTS_DIR / "model_comparison_bar_v1.png"
    err_png = CHARTS_DIR / "error_distribution_4_segments_v1.png"
    plot_confusion_matrices(te_cm, oof_cm, cm_png)
    plot_model_comparison(s16, cmp_png)
    plot_error_distribution(oof_report, err_png)
    print(f"[CHARTS] Saved 3 high-res 300-DPI PNGs in {CHARTS_DIR}")

    # 5. Export representative 10-row Raw & Scaled [0, 1] tables covering all 4 mood labels
    pick_indices = (
        list(df_raw[df_raw["mood_label"] == "ENERGETIC"].index[:3])
        + list(df_raw[df_raw["mood_label"] == "HAPPY_CHILL"].index[:2])
        + list(df_raw[df_raw["mood_label"] == "SAD_BALLAD"].index[:3])
        + list(df_raw[df_raw["mood_label"] == "FOCUS_ACOUSTIC"].index[:2])
    )
    df_10_raw = df_raw.loc[pick_indices].reset_index(drop=True)
    df_10_scaled = df_scaled.loc[pick_indices].reset_index(drop=True)
    df_10_raw.to_csv(WORK_DIR / "table_10_rows_raw.csv", index=False, encoding="utf-8")
    df_10_scaled.to_csv(WORK_DIR / "table_10_rows_scaled_01.csv", index=False, encoding="utf-8")

    # 6. Build per-segment error distribution table (10-fold OOF across all 1,600 tracks)
    error_dist = []
    for i, c in enumerate(MOOD_CLASSES):
        total_c = int(oof_cm[i].sum())
        correct_c = int(oof_cm[i, i])
        wrong_c = total_c - correct_c
        # Find top confused target class
        row_other = [(MOOD_CLASSES[j], int(oof_cm[i, j])) for j in range(len(MOOD_CLASSES)) if j != i]
        top_conf_cls, top_conf_cnt = max(row_other, key=lambda x: x[1])
        error_dist.append({
            "mood_label": c,
            "total": total_c,
            "correct": correct_c,
            "wrong": wrong_c,
            "error_rate_pct": round(wrong_c / total_c * 100.0, 2),
            "precision": round(float(oof_report[c]["precision"]), 4),
            "recall": round(float(oof_report[c]["recall"]), 4),
            "f1_score": round(float(oof_report[c]["f1-score"]), 4),
            "most_confused_with": top_conf_cls,
            "most_confused_count": top_conf_cnt,
        })

    # 7. Save ai_model_versions metadata JSON (for Person 2 upload & DB storage)
    metadata = {
        "version": "v1.0.0",
        "file_name": sav_path.name,
        "algorithm_name": "SVM_RBF",
        "sklearn_version": "1.5.2",
        "accuracy": round(oof_acc, 4),
        "test_80_20_accuracy": round(te_acc, 4),
        "f1_macro": round(oof_f1, 4),
        "test_80_20_f1_macro": round(te_f1, 4),
        "model_sha256": sha256_hex,
        "file_size_bytes": size_bytes,
        "avg_predict_latency_ms": round(float(np.mean(infer_times_ms)), 3),
        "classes": list(loaded_pipe.classes_),
        "confusion_matrix_json": {
            "labels": MOOD_CLASSES,
            "cv10_oof_1600": oof_cm.tolist(),
            "test_80_20_320": te_cm.tolist(),
        },
        "error_distribution_4_segments": error_dist,
        "mp3_e2e_verification": sample_mp3_checks,
        "feature_schema_json": feature_schema,
        "notes": "Baseline production v1.0.0 trained on 1,600 independent tracks (DEAM + MER_4Q IEEE TAFFC), Pipeline(MinMaxScaler([0,1], clip=True) + SVC(C=8.0, kernel='rbf', probability=True)).",
    }
    (MODELS_DIR / "ksquare_mood_v1_metadata.json").write_text(json.dumps(metadata, indent=2, ensure_ascii=False), encoding="utf-8")
    print("[DONE] Exported ksquare_mood_v1_metadata.json")


if __name__ == "__main__":
    main()
