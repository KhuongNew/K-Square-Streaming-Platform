"""
Parallel batch extractor for all 900 independent tracks of Panda et al. (IEEE TAFFC 2018)
4Q Russell Audio Emotion Dataset (MER_audio_taffc_dataset).
Uses the EXACT same feature_extractor.py (librosa, sr=22050, mono=True, middle 30s) as DEAM.
"""
from __future__ import annotations

import os
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("NUMBA_NUM_THREADS", "1")

from concurrent.futures import ProcessPoolExecutor, as_completed
import csv
from pathlib import Path
import sys
import time
from typing import Any, Dict, Tuple

import pandas as pd

from extract_deam_features import ensure_ffmpeg_in_venv
from feature_extractor import FEATURE_NAMES, extract_audio_features

MER_ROOT = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\MER_4Q_Dataset")
OUT_DIR = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments")
MER_CACHE_CSV = OUT_DIR / "mer4q_extracted_cache.csv"

QUAD_TO_MOOD = {
    "Q1": "ENERGETIC",
    "Q4": "HAPPY_CHILL",
    "Q3": "SAD_BALLAD",
    "Q2": "FOCUS_ACOUSTIC",
}


def _worker_init(scripts_dir: str) -> None:
    os.environ["PATH"] = scripts_dir + os.pathsep + os.environ.get("PATH", "")


def _process_one(task: Tuple[str, str, str, float]) -> Tuple[str, Dict[str, Any] | None, str | None]:
    track_id, mp3_path, quadrant, pquad = task
    try:
        feats = extract_audio_features(mp3_path)
        row: Dict[str, Any] = {
            "track_id": track_id,
            "quadrant": quadrant,
            "pquad": pquad,
            "mood_label": QUAD_TO_MOOD[quadrant],
        }
        row.update(feats)
        return track_id, row, None
    except Exception as exc:  # noqa: BLE001
        return track_id, None, f"{type(exc).__name__}: {exc}"


def main() -> None:
    ensure_ffmpeg_in_venv()
    meta_map: Dict[str, Dict[str, Any]] = {}
    with open(MER_ROOT / "panda_dataset_taffc_metadata.csv", "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for r in reader:
            sid = r["Song"].strip()
            meta_map[sid] = {
                "quadrant": r["Quadrant"].strip(),
                "pquad": float(r["PQuad"]),
            }

    tasks = []
    for q in ["Q1", "Q2", "Q3", "Q4"]:
        for p in sorted((MER_ROOT / q).glob("*.mp3")):
            sid = p.stem
            pquad = meta_map.get(sid, {}).get("pquad", 1.0)
            tasks.append((sid, str(p), q, pquad))

    print(f"[INFO] Found {len(tasks)} MER_4Q tracks across Q1..Q4.")
    workers = max(2, min(8, (os.cpu_count() or 4)))
    scripts_dir = str(Path(sys.executable).parent)

    rows = []
    errors = []
    t0 = time.time()
    with ProcessPoolExecutor(max_workers=workers, initializer=_worker_init, initargs=(scripts_dir,)) as pool:
        futures = {pool.submit(_process_one, t): t[0] for t in tasks}
        for idx, fut in enumerate(as_completed(futures), start=1):
            sid, row, err = fut.result()
            if row is not None:
                rows.append(row)
            else:
                errors.append((sid, err))
            if idx % 150 == 0 or idx == len(tasks):
                print(f"  [{idx}/{len(tasks)}] ok={len(rows)} err={len(errors)} elapsed={time.time()-t0:.1f}s")

    rows.sort(key=lambda r: r["track_id"])
    cols = ["track_id", "quadrant", "pquad"] + FEATURE_NAMES + ["mood_label"]
    df = pd.DataFrame(rows)[cols]
    df.to_csv(MER_CACHE_CSV, index=False, encoding="utf-8")
    print(f"[DONE] Saved {len(df)} rows x {len(df.columns)} cols to {MER_CACHE_CSV}")
    if errors:
        print(f"[WARN] Errors: {errors[:10]}")


if __name__ == "__main__":
    main()
