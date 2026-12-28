# K-Square Smart Mood — AI/ML Module (Person 1)

Tài liệu tóm tắt mô-đun học máy **Smart Mood** (phân loại 4 phân khúc tâm trạng âm thanh + xếp hạng tương đồng Euclidean kNN) và 5 endpoint FastAPI nội bộ trong `ai-media-service` (`:8000`).

---

## 1. Cấu trúc thư mục

```text
ai-media-service/
├── ai_lyric_system/
│   ├── smart_mood/
│   │   ├── __init__.py
│   │   ├── feature_extractor.py   # Trích xuất 53 đặc trưng librosa (30s giữa bài, sr=22050, mono)
│   │   └── runtime.py             # Quản lý model .sav trong RAM (SHA-256, BytesIO, kNN, cleanup)
│   └── api_server/
│       └── main_api.py            # 5 endpoint nội bộ /internal/ai/* bảo vệ bằng x-ai-media-secret
├── smart_mood_ml/
│   ├── artifacts/
│   │   ├── ksquare_mood_svm_rbf_v1.sav          # Pipeline(MinMaxScaler[0,1] + SVC RBF C=8.0)
│   │   ├── ksquare_mood_v1_metadata.json        # Metadata, SHA-256, confusion matrix, error stats
│   │   ├── ksquare_mood_svm_rbf_v2.sav          # Phiên bản v2.0.0 sẵn sàng demo Kích hoạt nóng & Rollback
│   │   └── ksquare_mood_v2_metadata.json        # Metadata v2.0.0 & đối chiếu v1 vs v2
│   ├── charts/                                  # Biểu đồ đánh giá thực nghiệm 300 DPI
│   ├── weka_evidence/                           # Ảnh chụp kiểm chứng Weka 3.8.6 (69.84% -> 87.06%)
│   ├── feature_extractor.py
│   ├── feature_schema.json                      # Khóa cứng thứ tự 53 đặc trưng + biên [1%, 99%]
│   ├── retrain_v2_from_feedback.py              # Script lọc phản hồi sạch (is_poison_suspect=0) & xuất .sav v2
│   ├── extract_deam_features.py
│   ├── extract_mer4q_features.py
│   ├── generate_datasets_and_run_weka.py
│   ├── run_day16_experiments.py
│   ├── run_day17_export_v1.py
│   ├── table_10_rows_raw.csv
│   └── table_10_rows_scaled_01.csv
└── test/
    └── test_smart_mood_api.py     # Unit & API tests cho cả 5 endpoint + Auto-Reload + SHA-256
```

---

## 2. Thông số mô hình sản xuất `v1.0.0`

| Thông số | Giá trị |
| --- | --- |
| Tệp tri thức | `smart_mood_ml/artifacts/ksquare_mood_svm_rbf_v1.sav` (`331,072 bytes` / `323.3 KB`) |
| Mã băm SHA-256 | `3b6a2b065154992d3b7d4c1771d2b290817d5dfa06e8a567af5378b2803fc318` |
| Thuật toán | `SVM_RBF` — `Pipeline(MinMaxScaler([0, 1], clip=True) + SVC(kernel='rbf', C=8.0, probability=True))` |
| Môi trường ghim cứng | `scikit-learn==1.5.2`, `numpy==1.26.4`, `scipy==1.14.1`, `joblib==1.4.2`, `librosa==0.10.2.post1` |
| Dữ liệu huấn luyện | 1.600 bài hát `.mp3` độc lập cấp `track_uid` (`1.021` DEAM + `579` IEEE TAFFC 4Q Russell) |
| Kiểm chứng Weka 3.8.6 (10-fold CV) | **87.0625%** (`1.393 / 1.600`, `Kappa = 0.8222`, tăng từ mốc cơ sở `69.8423%`) |
| Scikit-learn 10-fold Stratified CV | **87.69% ± 2.59%** (`F1-macro = 0.8602`) |
| Tập kiểm tra độc lập 80/20 (`N = 320`) | **86.88%** (`F1-macro = 0.8522`) |
| 4 nhãn `mood_label` chuẩn | `ENERGETIC`, `HAPPY_CHILL`, `SAD_BALLAD`, `FOCUS_ACOUSTIC` |

---

## 3. Hợp đồng 5 Endpoint FastAPI nội bộ (`x-ai-media-secret`)

Toàn bộ 5 route đều xác thực qua header `x-ai-media-secret` (`hmac.compare_digest` khớp `AI_MEDIA_INTERNAL_SECRET`):

1. `POST /internal/ai/models/load` (`multipart/form-data`: `model_file`, `version`, `expected_sha256`, `feature_schema_json`)
   - Kiểm tra khớp 100% SHA-256 trước khi giải tuần tự hóa bằng `joblib.load(io.BytesIO(raw_bytes))`.
   - Nạp nguyên tử vào RAM, **không** ghi file `.sav` tạm ra ổ đĩa.
2. `GET /internal/ai/models/active`
   - Trả trạng thái bộ nhớ suy luận hiện tại (`loaded`, `version`, `algorithm_name`, `sklearn_version`, `model_sha256`, `feature_count`, `classes`, `loaded_at`).
3. `POST /internal/ai/mood/predict-from-file` (`{ "media_file_id": <int> }`)
   - Nếu RAM chưa có model: trả `409` kèm mã `MODEL_NOT_LOADED` để `media-core-service` kích hoạt **Auto-Reload** từ MySQL `LONGBLOB`.
   - Tải luồng âm thanh qua `MediaInputAcquirer` (`GET /internal/media/files/{fileId}/ai-source`), trích xuất 53 đặc trưng `librosa`, dự đoán `mood_label`, `mood_confidence`, chuẩn hóa vector `[0, 1]` (`audio_features`) và xóa sạch file tạm ngay trong khối `finally`.
4. `POST /internal/ai/mood/recommend-knn` (`{ target_mood, seed_features, prompt, limit, candidates }`)
   - Nếu RAM chưa có model: trả `409 MODEL_NOT_LOADED`.
   - Xếp hạng ứng viên bằng khoảng cách Euclidean trên vector 53 chiều `[0, 1]` (theo `seed_features` hoặc tâm điểm cụm `target_mood`), quy đổi điểm tương đồng `similarity_score = round(100 / (1 + d), 2)`.
5. `POST /internal/ai/maintenance/cleanup` (`{ clean_temp_files, rotate_logs }`)
   - Quét xóa tệp tạm quá 15 phút trong `temp_root` và xoay vòng tệp log vượt ngưỡng, trả báo cáo dung lượng đã giải phóng.

---

## 4. Tái huấn luyện `.sav` v2 từ phản hồi sạch & Chạy kiểm thử

### 4.1. Chạy tái huấn luyện từ tệp xuất `GET /api/admin/ai-models/feedback-export?format=csv`
Script `smart_mood_ml/retrain_v2_from_feedback.py` tự động loại bỏ cột `user_id` (bảo vệ quyền riêng tư), loại mọi bản ghi `is_poison_suspect = 1`, kết hợp phản hồi sạch (`LIKE` và `DISLIKE` có `mood_context` xác định) với tập gốc 1.600 bài và xuất `ksquare_mood_svm_rbf_v2.sav` + `ksquare_mood_v2_metadata.json`:

```powershell
python smart_mood_ml/retrain_v2_from_feedback.py --feedback-csv path/to/feedback_export.csv --version v2.0.0
```

Bản mẫu `v2.0.0` đóng gói sẵn để Người 2 kiểm thử **Upload → Kích hoạt nóng v2 → Rollback v1** trên trang `AdminAIModels`:
- Tệp: `smart_mood_ml/artifacts/ksquare_mood_svm_rbf_v2.sav` (`307,550 bytes`)
- SHA-256: `cd97fd1d17c5b6640d226aee441973eb92cec8257211f0a0f7cfbd18a12833e0`
- Hiệu năng 10-fold CV: `Accuracy = 86.94%`, `F1-macro = 0.8523` (`scikit-learn==1.5.2`)

### 4.2. Chạy kiểm thử

```powershell
cd ai-media-service
pytest -q test/test_smart_mood_api.py
```
