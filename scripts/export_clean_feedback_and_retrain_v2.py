"""Export clean recommendation feedback (no user_id, is_poison_suspect=0) from MySQL,
retrain v2.0.0 using retrain_v2_from_feedback.py, update MySQL ai_model_versions for v2.0.0,
and copy all model artifacts (v1, v2, v3) into Data/models/.
"""
from __future__ import annotations

import csv
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "Data"
ARTIFACTS_DIR = ROOT / "ai-media-service" / "smart_mood_ml" / "artifacts"
SCHEMA_PATH = ROOT / "ai-media-service" / "smart_mood_ml" / "feature_schema.json"
RETRAIN_SCRIPT = ROOT / "ai-media-service" / "smart_mood_ml" / "retrain_v2_from_feedback.py"
BASE_DATASET = ROOT / "ai-media-service" / "smart_mood_ml" / "dataset" / "mood_dataset_day16_1600_full53_raw.csv"


def run_mysql(sql: str, db: str = "media_core_db") -> str:
    p = subprocess.run(
        [
            "docker", "compose", "exec", "-T", "mysql", "sh", "-c",
            f'mysql --default-character-set=utf8mb4 -N -B --raw -uroot -p"$MYSQL_ROOT_PASSWORD" {db}',
        ],
        cwd=str(ROOT),
        input=sql.encode("utf-8"),
        capture_output=True,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", errors="replace").strip())
    return p.stdout.decode("utf-8", errors="replace")


def sql_esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace("'", "''").replace("\r", "").replace("\n", "\\n")


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    fb_csv_path = DATA_DIR / "clean_feedback_export.csv"

    print("[1] Exporting clean recommendation_feedback (is_poison_suspect=0, privacy-safe without user_id)...")
    out = run_mysql("""
SELECT
  rf.id,
  rf.media_item_id,
  COALESCE(rf.mood_context, ''),
  COALESCE(rf.prompt_text, ''),
  rf.strategy_used,
  rf.feedback_type,
  rf.is_poison_suspect,
  COALESCE(m.mood_label, ''),
  COALESCE(m.mood_confidence, 0),
  COALESCE(CAST(m.audio_features_json AS CHAR), ''),
  rf.created_at
FROM recommendation_feedback rf
JOIN media_items m ON m.id = rf.media_item_id
WHERE rf.is_poison_suspect = 0
  AND m.audio_features_json IS NOT NULL
ORDER BY rf.id ASC;
""")

    rows = []
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) < 11:
            continue
        rows.append({
            "feedback_id": parts[0],
            "media_item_id": parts[1],
            "mood_context": parts[2],
            "prompt_text": parts[3],
            "strategy_used": parts[4],
            "feedback_type": parts[5],
            "is_poison_suspect": parts[6],
            "predicted_mood_label": parts[7],
            "mood_confidence": parts[8],
            "audio_features_json": parts[9],
            "created_at": parts[10],
        })

    fieldnames = [
        "feedback_id", "media_item_id", "mood_context", "prompt_text",
        "strategy_used", "feedback_type", "is_poison_suspect",
        "predicted_mood_label", "mood_confidence", "audio_features_json", "created_at",
    ]
    with fb_csv_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)
    print(f"    Exported {len(rows)} clean feedback rows -> {fb_csv_path}")

    print("[2] Running retrain_v2_from_feedback.py with real clean feedback CSV...")
    proc = subprocess.run(
        [
            sys.executable,
            str(RETRAIN_SCRIPT),
            "--base-dataset", str(BASE_DATASET),
            "--feedback-csv", str(fb_csv_path),
            "--output-dir", str(ARTIFACTS_DIR),
            "--version", "v2.0.0",
        ],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Retrain failed:\n{proc.stderr}\n{proc.stdout}")
    print(proc.stdout.strip())

    # Update MySQL ai_model_versions for v2.0.0 with the genuinely retrained .sav
    print("[3] Updating v2.0.0 in MySQL ai_model_versions...")
    sav_path = ARTIFACTS_DIR / "ksquare_mood_svm_rbf_v2.sav"
    meta_path = ARTIFACTS_DIR / "ksquare_mood_v2_metadata.json"
    sav_bytes = sav_path.read_bytes()
    sha = hashlib.sha256(sav_bytes).hexdigest()
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    schema_raw = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    schema_json = json.dumps(
        {
            "features": schema_raw["feature_names"],
            "feature_names": schema_raw["feature_names"],
            "clip_bounds": schema_raw.get("clip_bounds", {}),
        },
        ensure_ascii=False,
    )
    cm_raw = meta.get("confusion_matrix_json", {})
    cm_json = json.dumps(
        {
            "labels": cm_raw.get("labels", ["ENERGETIC", "HAPPY_CHILL", "SAD_BALLAD", "FOCUS_ACOUSTIC"]),
            "matrix": cm_raw.get("cv10_oof_1600", []),
        },
        ensure_ascii=False,
    )
    fb_stats = meta.get("feedback_stats", {})
    notes = (
        f"Phiên bản v2.0.0 tái huấn luyện thật bằng retrain_v2_from_feedback.py từ 1.600 mẫu gốc + "
        f"{fb_stats.get('accepted_like', 0)} phản hồi LIKE sạch và "
        f"{fb_stats.get('accepted_corrective_dislike', 0)} phản hồi DISLIKE hiệu chỉnh "
        f"(tổng {meta.get('training_samples_total', 1600)} mẫu sau lọc chống đầu độc)."
    )

    run_mysql(f"""
UPDATE ai_model_versions
SET accuracy = {float(meta['accuracy']):.4f},
    f1_macro = {float(meta['f1_macro']):.4f},
    feature_schema_json = '{sql_esc(schema_json)}',
    confusion_matrix_json = '{sql_esc(cm_json)}',
    model_sha256 = '{sha}',
    file_size_bytes = {len(sav_bytes)},
    model_blob = 0x{sav_bytes.hex()},
    notes = '{sql_esc(notes)}'
WHERE version = 'v2.0.0';
""")
    print(f"    Updated v2.0.0 in DB (sha256={sha[:16]}..., size={len(sav_bytes):,} bytes)")

    # Copy all model artifacts into Data/models/
    models_out = DATA_DIR / "models"
    models_out.mkdir(parents=True, exist_ok=True)
    for p in ARTIFACTS_DIR.glob("*"):
        if p.is_file():
            shutil.copy2(p, models_out / p.name)
    print(f"[4] Copied all model artifacts to {models_out}")


if __name__ == "__main__":
    main()
