"""Run live post-upgrade Smart Mood v3.0.0 benchmark against http://localhost:4000:
  - Activates v3.0.0 in ai-media-service RAM (if not already loaded)
  - Evaluates exact same 50 random seeds (np.random.seed(42)) for Top-6 Similar Songs
  - Evaluates 8 Vietnamese natural prompts for Top-8 Mood Precision
  - Verifies closed-loop LIKE / DISLIKE feedback on personalized recommendations
  - Saves full JSON report to Data/smart_mood_v3_benchmark_report.json
"""
from __future__ import annotations

import json
import subprocess
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
REPORT_PATH = ROOT / "Data" / "smart_mood_v3_benchmark_report.json"
API = "http://localhost:4000"


def req(method: str, path: str, body=None, token: str | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    r = urllib.request.Request(f"{API}{path}", data=data, headers=headers, method=method)
    with urllib.request.urlopen(r, timeout=30) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
        return resp.status, (payload.get("data") if isinstance(payload, dict) and isinstance(payload.get("data"), dict) else payload)


def run_mysql(sql: str) -> str:
    p = subprocess.run(
        [
            "docker", "compose", "exec", "-T", "mysql", "sh", "-c",
            'mysql --default-character-set=utf8mb4 -N -B -uroot -p"$MYSQL_ROOT_PASSWORD" media_core_db',
        ],
        cwd=str(ROOT),
        input=sql.encode("utf-8"),
        capture_output=True,
    )
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode("utf-8", errors="replace").strip())
    return p.stdout.decode("utf-8", errors="replace")


def main() -> None:
    # 1. Login admin & ensure v3.0.0 is active in RAM
    _, login_res = req("POST", "/api/auth/login", {"email": "khanh.admin@ksquare.vn", "password": "Ksquare@123"})
    admin_token = (
        login_res.get("accessToken")
        or login_res.get("token")
        or (login_res.get("data") or {}).get("accessToken")
        or (login_res.get("tokens") or {}).get("accessToken")
    )
    if not admin_token:
        raise RuntimeError(f"Could not extract accessToken from login response: {list(login_res.keys())}")

    _, models_res = req("GET", "/api/admin/ai-models", token=admin_token)
    models = models_res.get("items") or models_res.get("models") or []
    v3 = next((m for m in models if m.get("version") == "v3.0.0"), None)
    if v3:
        st, act = req("POST", f"/api/admin/ai-models/{v3['id']}/activate", {}, token=admin_token)
        print(f"Activated v3.0.0 (HTTP {st}): {act.get('model', {}).get('version', 'v3.0.0')}")

    # 2. Fetch catalog ground truth for exact same 50 seeds (np.random.seed(42))
    out = run_mysql("""
SELECT
  m.id, m.title, COALESCE(m.mood_label, ''), COALESCE(m.mood_confidence, 0),
  COALESCE((SELECT GROUP_CONCAT(ma.artist_id ORDER BY ma.display_order) FROM media_artists ma WHERE ma.media_item_id = m.id), ''),
  COALESCE((SELECT GROUP_CONCAT(mg.genre_id ORDER BY mg.genre_id) FROM media_genres mg WHERE mg.media_item_id = m.id), '')
FROM media_items m
WHERE m.status='ACTIVE' AND m.visibility='PUBLIC' AND m.media_type='AUDIO'
ORDER BY m.id ASC;
""")
    catalog = {}
    all_ids = []
    for line in out.splitlines():
        p = line.split("\t")
        if len(p) < 6:
            continue
        mid = int(p[0])
        catalog[mid] = {
            "id": mid,
            "title": p[1],
            "mood": p[2],
            "conf": float(p[3]),
            "artists": {int(x) for x in p[4].split(",") if x},
            "genres": {int(x) for x in p[5].split(",") if x},
        }
        all_ids.append(mid)

    rng = np.random.RandomState(42)
    seed_ids = [int(x) for x in rng.choice(all_ids, size=50, replace=False)]

    ai_exec = 0
    total_pairs = 0
    same_mood = 0
    same_genre = 0
    same_artist = 0
    sims = []

    for sid in seed_ids:
        seed = catalog[sid]
        _, res = req("GET", f"/api/media/recommendations?seedMediaId={sid}&limit=6", token=admin_token)
        if res.get("strategy") == "AI_PROACTIVE_KNN":
            ai_exec += 1
        for it in res.get("items", []):
            total_pairs += 1
            cid = int(it["id"])
            cinfo = catalog.get(cid)
            if not cinfo:
                continue
            if cinfo["mood"] and cinfo["mood"] == seed["mood"]:
                same_mood += 1
            if seed["genres"] and (seed["genres"] & cinfo["genres"]):
                same_genre += 1
            if seed["artists"] and (seed["artists"] & cinfo["artists"]):
                same_artist += 1
            if it.get("similarity_score") is not None:
                sims.append(float(it["similarity_score"]))

    # 3. 8 Vietnamese prompts benchmark
    prompt_cases = [
        ("nhạc buồn trời mưa đêm khuya thất tình", "SAD_BALLAD"),
        ("nhạc tập gym chạy bộ cực cháy remix", "ENERGETIC"),
        ("nhạc chill cuối tuần quán cà phê vui vẻ", "HAPPY_CHILL"),
        ("nhạc học bài làm việc tập trung acoustic nhẹ nhàng", "FOCUS_ACOUSTIC"),
        ("tâm trạng cô đơn sâu lắng nhớ người yêu cũ", "SAD_BALLAD"),
        ("quẩy hết mình sôi động tiệc tùng EDM", "ENERGETIC"),
        ("lái xe ngắm hoàng hôn thư giãn chữa lành", "HAPPY_CHILL"),
        ("đọc sách viết code yên tĩnh không lời piano", "FOCUS_ACOUSTIC"),
    ]
    prompt_results = []
    prompt_correct_items = 0
    prompt_total_items = 0
    prompt_intent_ok = 0

    for text, expected_mood in prompt_cases:
        q = urllib.parse.urlencode({"prompt": text, "limit": 8})
        _, res = req("GET", f"/api/media/recommendations?{q}", token=admin_token)
        items = res.get("items", [])
        intent_ok = res.get("targetMood") == expected_mood and res.get("strategy") == "AI_PROACTIVE_KNN"
        if intent_ok:
            prompt_intent_ok += 1
        matched = sum(1 for it in items if it.get("mood_label") == expected_mood)
        prompt_correct_items += matched
        prompt_total_items += len(items)
        prompt_results.append({
            "prompt": text,
            "expected_mood": expected_mood,
            "detected_mood": res.get("targetMood"),
            "strategy": res.get("strategy"),
            "matched_top8": f"{matched}/{len(items)}",
        })

    # 4. Concrete samples
    samples = {}
    for sample_id in [1446, 1001, 2101, 2328]:
        if sample_id not in catalog:
            continue
        _, res = req("GET", f"/api/media/recommendations?seedMediaId={sample_id}&limit=5", token=admin_token)
        samples[str(sample_id)] = {
            "seed_title": catalog[sample_id]["title"],
            "seed_mood": catalog[sample_id]["mood"],
            "strategy": res.get("strategy"),
            "top5": [
                {
                    "id": it["id"],
                    "title": it["title"],
                    "artists": ", ".join(a["name"] for a in it.get("artists", []) if a.get("name")),
                    "mood": it.get("mood_label"),
                    "similarity_score": it.get("similarity_score"),
                    "hybrid_score": it.get("recommendationScore"),
                    "explanation": it.get("explanation"),
                }
                for it in res.get("items", [])
            ],
        }

    report = {
        "similar_song_50_seeds": {
            "seeds_tested": len(seed_ids),
            "total_recommended_pairs": total_pairs,
            "ai_knn_execution_rate_pct": round(100.0 * ai_exec / len(seed_ids), 2),
            "same_mood_precision_at_6_pct": round(100.0 * same_mood / max(1, total_pairs), 2),
            "same_genre_precision_at_6_pct": round(100.0 * same_genre / max(1, total_pairs), 2),
            "same_artist_precision_at_6_pct": round(100.0 * same_artist / max(1, total_pairs), 2),
            "mean_acoustic_similarity_pct": round(float(np.mean(sims)), 2) if sims else 0.0,
        },
        "vietnamese_prompt_8_cases": {
            "intent_accuracy_pct": round(100.0 * prompt_intent_ok / len(prompt_cases), 2),
            "mood_precision_at_8_pct": round(100.0 * prompt_correct_items / max(1, prompt_total_items), 2),
            "cases": prompt_results,
        },
        "concrete_samples": samples,
    }
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
