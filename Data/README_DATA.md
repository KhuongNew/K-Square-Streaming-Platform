# Thư mục Data/ — Đồ án Phát triển các hệ thống thông minh (Nhóm 28 — K-Square Streaming Platform)

Thư mục này tổng hợp đầy đủ bộ dữ liệu huấn luyện (1.600 bài hát), dữ liệu đánh giá, các phiên bản mô hình `.sav` (`v1.0.0`, `v2.0.0`, `v3.0.0`), minh chứng Weka, phản hồi sạch của người dùng và bản sao lưu toàn bộ Cơ sở dữ liệu (CSDL) kết nối trực tiếp kho audio & hình ảnh trên **Cloudflare R2** (`ksquare-media`).

---

## 1. Cấu trúc thư mục `Data/`

```text
Data/
├── dataset_1600/                          # Bộ dữ liệu huấn luyện chuẩn 1.600 bài (53 đặc trưng âm thanh Librosa)
│   ├── mood_dataset_day16_1600_full53_raw.csv        # Dữ liệu gốc 1.600 mẫu x 53 đặc trưng (chưa chuẩn hóa)
│   ├── mood_dataset_day16_1600_full53_scaled_01.csv  # Dữ liệu chuẩn hóa Min-Max [0, 1] (Python/Scikit-learn)
│   ├── mood_dataset_day16_1600_full53_scaled_01.arff # Định dạng ARFF chuẩn hóa [0, 1] (mở trực tiếp bằng Weka 3.8.6)
│   ├── mood_dataset_day16_1600_top14_raw.csv         # Bản rút gọn Top 14 đặc trưng quan trọng nhất (raw)
│   ├── mood_dataset_day16_1600_top14_scaled_01.csv   # Bản rút gọn Top 14 đặc trưng [0, 1] (CSV)
│   ├── mood_dataset_day16_1600_top14_scaled_01.arff  # Bản rút gọn Top 14 đặc trưng [0, 1] (Weka ARFF)
│   ├── feature_schema.json                           # Danh sách 53 tên đặc trưng & ngưỡng cắt ngoại lai (q01/q99)
│   ├── day16_summary.json                            # Kết quả đối sánh các thuật toán trên 1.600 bài (10-fold CV & 80/20)
│   ├── table_10_rows_raw.csv                         # Bảng mẫu 10 dòng dữ liệu gốc trích cho báo cáo
│   └── table_10_rows_scaled_01.csv                   # Bảng mẫu 10 dòng dữ liệu sau chuẩn hóa [0, 1]
│
├── models/                                # Các phiên bản mô hình tri thức (.sav, scikit-learn==1.5.2) & metadata SHA-256
│   ├── ksquare_mood_svm_rbf_v1.sav        # v1.0.0: SVM-RBF nền tảng (10-fold CV 87.69%, F1-macro 86.02%)
│   ├── ksquare_mood_v1_metadata.json
│   ├── ksquare_mood_svm_rbf_v2.sav        # v2.0.0: Tái huấn luyện thật từ 1.600 mẫu gốc + 226 phản hồi sạch
│   ├── ksquare_mood_v2_metadata.json
│   ├── ksquare_mood_ensemble_v3.sav       # v3.0.0: SVM-RBF Weighted tối ưu (10-fold CV 88.25%, Holdout 88.12%, F1-macro 86.96%)
│   └── ksquare_mood_v3_metadata.json
│
├── clean_feedback_export.csv              # 258 bản ghi phản hồi sạch xuất từ DB (đã lọc is_poison_suspect=0, ẩn danh)
├── smart_mood_v3_benchmark_report.json    # Báo cáo đo đạc trực tuyến 50 bài gốc ngẫu nhiên (Top-6) + 8 câu lệnh tiếng Việt (Top-8)
├── weka_evidence/                         # Ảnh chụp Weka Explorer & log đánh giá Weka
├── charts/                                # Biểu đồ ma trận nhầm lẫn, phân bố lỗi 4 phân khúc, so sánh mô hình
└── database_dump/
    └── ksquare_full_dump.sql              # Bản sao lưu đầy đủ 4 CSDL (auth_db, media_core_db, payment_db, search_db) trỏ Cloudflare R2
```

---

## 2. Hướng dẫn nạp CSDL & phát nhạc trực tuyến qua Cloudflare R2

Toàn bộ kho 1.326 bài hát MP3, ảnh bìa bài hát, ảnh album và ảnh đại diện nghệ sĩ (~5,8 GB) được lưu trên **Cloudflare R2** (`bucket: ksquare-media`) nên không cần tải thủ công kho audio nặng về máy.

### Bước 1: Chuẩn bị file `.env` ở thư mục gốc dự án
- **Đối với giảng viên (tải từ Google Drive `28_Source_Code.zip`)**: File `.env` kết nối Cloudflare R2 đã được đóng gói sẵn trong thư mục gốc, **không cần cấu hình thêm**.
- **Đối với thành viên nhóm (clone từ GitHub)**: Copy `.env.r2.example` thành `.env` và dán 4 thông số R2 chia sẻ trong nhóm chat (không commit `.env` lên GitHub).

### Bước 2: Khởi động Docker & nạp CSDL
```bash
docker compose up -d
```
Sau đó nạp dữ liệu bằng **1 trong 2 cách**:
- **Windows**: Nhấp đúp `scripts/Nap_Du_Lieu_DB.bat` (chỉ cần giải nén `28_Data.zip` đặt thư mục `Data/` vào thư mục gốc dự án trước khi chạy).
- **Dòng lệnh**:
```bash
docker compose exec -T mysql sh -c 'mysql --default-character-set=utf8mb4 -uroot -p"$MYSQL_ROOT_PASSWORD"' < Data/database_dump/ksquare_full_dump.sql
docker compose restart media-core-service search-service
```

### Bước 3: Truy cập hệ thống
- **Trang nghe nhạc**: `http://localhost:5173`
- **Tài khoản Admin**: `khanh.admin@ksquare.vn` / `Ksquare@123`
- **Tài khoản Premium**: `quocbao.le@gmail.com` / `Ksquare@123`
