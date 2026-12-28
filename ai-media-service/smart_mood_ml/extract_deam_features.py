"""
Parallel batch extractor for all 1,802 DEAM tracks.
Produces deam_extracted_cache.csv containing song_id, Russell annotations, and 53 librosa features.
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
import shutil
import sys
import time
from typing import Any, Dict, Tuple

import imageio_ffmpeg
import pandas as pd

from feature_extractor import FEATURE_NAMES, extract_audio_features

DEAM_ROOT = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\DEAM_Dataset")
AUDIO_DIR = DEAM_ROOT / "DEAM_audio" / "MEMD_audio"
ANN_DIR = DEAM_ROOT / "DEAM_Annotations" / "annotations" / "annotations averaged per song" / "song_level"
OUT_DIR = Path(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments")
CACHE_CSV = OUT_DIR / "deam_extracted_cache.csv"


def ensure_ffmpeg_in_venv() -> str:
    src = Path(imageio_ffmpeg.get_ffmpeg_exe())
    scripts_dir = Path(sys.executable).parent
    dst = scripts_dir / "ffmpeg.exe"
    if not dst.exists():
        shutil.copy2(src, dst)
    os.environ["PATH"] = str(scripts_dir) + os.pathsep + os.environ.get("PATH", "")
    return str(dst)


def _worker_init(scripts_dir: str) -> None:
    os.environ["PATH"] = scripts_dir + os.pathsep + os.environ.get("PATH", "")


def _process_one(task: Tuple[int, str, Dict[str, float]]) -> Tuple[int, Dict[str, Any] | None, str | None]:
    song_id, mp3_path, ann = task
    try:
        feats = extract_audio_features(mp3_path)
        row: Dict[str, Any] = {
            "track_id": song_id,
            "valence_mean": ann["valence_mean"],
            "valence_std": ann["valence_std"],
            "arousal_mean": ann["arousal_mean"],
            "arousal_std": ann["arousal_std"],
        }
        row.update(feats)
        return song_id, row, None
    except Exception as exc:  # noqa: BLE001
        return song_id, None, f"{type(exc).__name__}: {exc}"


def load_annotations() -> Dict[int, Dict[str, float]]:
    records: Dict[int, Dict[str, float]] = {}
    for fname in [
        "static_annotations_averaged_songs_1_2000.csv",
        "static_annotations_averaged_songs_2000_2058.csv",
    ]:
        with open(ANN_DIR / fname, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for raw in reader:
                clean = {k.strip(): v.strip() for k, v in raw.items() if k is not None}
                sid = int(clean["song_id"])
                records[sid] = {
                    "valence_mean": float(clean["valence_mean"]),
                    "valence_std": float(clean["valence_std"]),
                    "arousal_mean": float(clean["arousal_mean"]),
                    "arousal_std": float(clean["arousal_std"]),
                }
    return records


def main() -> None:
    ffmpeg_path = ensure_ffmpeg_in_venv()
    print(f"[INFO] ffmpeg ready at: {ffmpeg_path}")

    annotations = load_annotations()
    mp3_map = {int(p.stem): p for p in AUDIO_DIR.glob("*.mp3") if p.stem.isdigit()}
    common_ids = sorted(set(annotations.keys()) & set(mp3_map.keys()))
    print(f"[INFO] Matched tracks to extract: {len(common_ids)}")

    # Quick single-file smoke test first
    first_id = common_ids[0]
    t0 = time.time()
    test_feats = extract_audio_features(mp3_map[first_id])
    print(
        f"[SMOKE] track_id={first_id} extracted {len(test_feats)} features in {time.time() - t0:.2f}s "
        f"(tempo={test_feats['tempo']:.2f}, centroid={test_feats['spectral_centroid_mean']:.1f})"
    )

    tasks = [(sid, str(mp3_map[sid]), annotations[sid]) for sid in common_ids]
    workers = max(2, min(8, (os.cpu_count() or 4)))
    scripts_dir = str(Path(sys.executable).parent)
    print(f"[INFO] Running ProcessPoolExecutor with max_workers={workers} ...")

    rows = []
    errors = []
    start = time.time()
    with ProcessPoolExecutor(max_workers=workers, initializer=_worker_init, initargs=(scripts_dir,)) as pool:
        futures = {pool.submit(_process_one, t): t[0] for t in tasks}
        for idx, fut in enumerate(as_completed(futures), start=1):
            sid, row, err = fut.result()
            if row is not None:
                rows.append(row)
            else:
                errors.append((sid, err))
            if idx % 200 == 0 or idx == len(tasks):
                elapsed = time.time() - start
                print(f"  [{idx}/{len(tasks)}] ok={len(rows)} err={len(errors)} elapsed={elapsed:.1f}s")

    rows.sort(key=lambda r: r["track_id"])
    cols = ["track_id", "valence_mean", "valence_std", "arousal_mean", "arousal_std"] + FEATURE_NAMES
    df = pd.DataFrame(rows)[cols]
    df.to_csv(CACHE_CSV, index=False, encoding="utf-8")
    print(f"[DONE] Saved {len(df)} rows x {len(df.columns)} cols to {CACHE_CSV}")
    if errors:
        print(f"[WARN] Failed tracks ({len(errors)}): {errors[:10]}")


if __name__ == "__main__":
    main()
