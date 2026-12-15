# Hướng dẫn Onboarding Team — K-Square Smart Mood & Recommendation

Tài liệu này giúp **Người 1 (AI/ML)** và **Người 3 (Frontend)** kéo code mới nhất từ `origin/main` về chạy local trơn tru, tránh đụng độ schema/môi trường/phiên bản thư viện.

---

## 1. Tài liệu cần nhận kèm & Phân chia vùng Git

- **Bộ 3 file Word môn học** (`01-ke-hoach-va-chia-viec-nhom-k-square.docx`, `02-dan-y-va-khung-bao-cao-giua-ky-k-square.docx`, `03-prd-ky-thuat-k-square-va-bo-chot-van-dap.docx`) nằm **ngoài Git** — nhận trực tiếp từ Trưởng nhóm (Người 2).
- **Hợp đồng API chuẩn:** xem [API_CONTRACTS.md](./API_CONTRACTS.md).

| Vai trò | Thư mục sở hữu chính | Không tự ý sửa ngoài phạm vi |
| --- | --- | --- |
| **Người 1 (AI/ML)** | `ai-media-service/` | `media-core-service/`, `api-gateway/`, `frontend/` |
| **Người 2 (DB / Backend / Gateway)** | `media-core-service/`, `api-gateway/`, DB schema/migrations | `ai-media-service/ai_lyric_system/`, `frontend/src/` |
| **Người 3 (Frontend)** | `frontend/` | `media-core-service/`, `ai-media-service/` |

---

## 2. Khởi động nhanh lần đầu (Fresh clone)

> Lưu ý: `ai-media-service` đã nằm sẵn trong stack mặc định của `docker-compose.yml` (không cần `--profile ai` cho Smart Mood).

1. Pull code mới nhất và build toàn bộ stack:

```powershell
git pull origin main
docker compose up -d --build
```

2. Kiểm tra tất cả 6 endpoint health (gồm cả `ai-media-service`):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\.agents\skills\ksquare-dev-ops\scripts\health-check.ps1 -IncludeAi
```

3. Bảng cổng dịch vụ local:

| Dịch vụ | Cổng host | Ghi chú |
| --- | --- | --- |
| `frontend` | `5173` | Giao diện React (`http://localhost:5173`) |
| `api-gateway` | `4000` | Điểm vào API duy nhất cho Frontend (`http://localhost:4000`) |
| `auth-service` | `4001` | Quản lý user, JWT, OTP |
| `media-core-service` | `4002` | Catalog, Recommendations, Admin AI Models |
| `payment-service` | `4003` | Thanh toán & gói cước |
| `search-service` | `4004` | Tìm kiếm & index dẫn xuất |
| `ai-media-service` | `8000` | FastAPI Python AI (lyrics + Smart Mood nội bộ) |
| `mysql` | `3307` | MySQL 8.4 (trong container là `3306`) |
| `minio` | `9000` / `9001` | Object Storage API / Console |

---

## 3. Nếu máy đã có sẵn Docker MySQL volume cũ (`k_square_mysql_data`)

- **Clone mới hoàn toàn (volume chưa tồn tại):** MySQL tự chạy `media-core-service/database/schema.sql`, trong đó đã có sẵn cột mood, bảng `recommendation_feedback` và `ai_model_versions`.
- **Đã từng chạy Docker trước đây (đã có `k_square_mysql_data`):** cần apply thủ công migration `013` bằng PowerShell:

```powershell
Get-Content -Raw media-core-service\database\migrations\013_smart_mood_and_ai_models.sql | docker exec -i k_square_mysql mysql -uroot -pksquare_dev_root media_core_db
```

Kiểm tra nhanh schema sau khi chạy:

```powershell
docker exec -i k_square_mysql mysql -uroot -pksquare_dev_root media_core_db -e "SHOW TABLES LIKE 'ai_model_versions'; SHOW TABLES LIKE 'recommendation_feedback'; SHOW COLUMNS FROM media_items LIKE 'mood_%';"
```

---

## 4. Tạo & kích hoạt tài khoản `ADMIN` local (tránh lỗi `403 EMAIL_NOT_VERIFIED`)

Trong `docker-compose.yml`, mặc định `SMTP_ENABLED=false` nên tài khoản mới đăng ký có `status = 'PENDING_EMAIL'` và sẽ bị chặn đăng nhập (`403 EMAIL_NOT_VERIFIED`) nếu chưa kích hoạt trong `auth_db`.

1. Đăng ký tài khoản qua Frontend (`http://localhost:5173`) hoặc gọi `POST http://localhost:4000/api/auth/register` (ví dụ `admin@example.com`).
2. Kích hoạt email và gán quyền `ADMIN` trong MySQL (`auth_db`):

```powershell
docker exec -i k_square_mysql mysql -uroot -pksquare_dev_root auth_db -e "UPDATE users SET status='ACTIVE', email_verified_at=UTC_TIMESTAMP() WHERE email='admin@example.com'; INSERT IGNORE INTO user_roles (user_id, role_id) SELECT u.id, r.id FROM users u JOIN roles r ON r.name='ADMIN' WHERE u.email='admin@example.com';"
```

*(Thay `admin@example.com` bằng email bạn vừa đăng ký.)*

---

## 5. Hợp đồng đóng băng cho cả team (Frozen Contracts)

### 5.1. Nhãn Mood & Ngưỡng tin cậy
- 4 mã `mood_label` cố định (khớp `ENUM` MySQL và validator backend):
  - `ENERGETIC`
  - `HAPPY_CHILL`
  - `SAD_BALLAD`
  - `FOCUS_ACOUSTIC`
- Ngưỡng tin cậy tối thiểu (`MOOD_CONFIDENCE_THRESHOLD`): `0.6`. Dưới `0.6`, backend tự kích hoạt **Knowledge Override**.

### 5.2. Phiên bản Python ML bắt buộc (Python 3.11)
`ai-media-service/requirements.txt` đã ghim cứng:

```txt
numpy==1.26.4
scipy==1.14.1
scikit-learn==1.5.2
joblib==1.4.2
librosa==0.10.2.post1
soundfile==0.12.1
```

> **Cảnh báo cho Người 1:** Khi train và export file `.sav` (`joblib`/`pickle`), **phải dùng đúng `scikit-learn==1.5.2` và `numpy==1.26.4`** (tốt nhất chạy hoặc kiểm tra trong Python 3.11 / container `ai-media-service`). Lệch phiên bản có thể gây lỗi không nạp được `.sav` từ `LONGBLOB` vào RAM.

### 5.3. Secret nội bộ giữa `media-core-service` và `ai-media-service`
- Header bắt buộc trên các route `/internal/ai/*`: `x-ai-media-secret`
- Giá trị mặc định trong `docker-compose.yml`: `ksquare_ai_internal_dev` (biến môi trường `AI_MEDIA_INTERNAL_SECRET`).

### 5.4. Tóm tắt Endpoints theo vai trò

**Cho Người 1 cài đặt trên `ai-media-service` (`:8000`, bảo vệ bằng `x-ai-media-secret`):**
- `POST /internal/ai/models/load` (`multipart/form-data`: `model_file`, `version`, `expected_sha256`, `feature_schema_json`)
- `GET /internal/ai/models/active`
- `POST /internal/ai/mood/predict-from-file` (`{ media_file_id }`)
- `POST /internal/ai/mood/recommend-knn` (`{ target_mood, seed_features, prompt, limit, candidates }`)
- `POST /internal/ai/maintenance/cleanup` (`{ clean_temp_files, rotate_logs }`)

**Cho Người 3 gọi qua `api-gateway` (`:4000`):**
- Public / Optional auth: `GET /api/media/recommendations?limit=20&mood=...&seedMediaId=...&prompt=...`
- USER (JWT): `POST /api/media/:id/recommendation-feedback` (`{ feedback_type: "LIKE" | "DISLIKE", mood_context, prompt_text, strategy_used }`)
- ADMIN (JWT):
  - `GET /api/admin/media?moodLabel=ENERGETIC|HAPPY_CHILL|SAD_BALLAD|FOCUS_ACOUSTIC`
  - `POST /api/admin/media/:id/analyze-mood`
  - `GET /api/admin/ai-models`
  - `POST /api/admin/ai-models/upload` (`multipart/form-data`, trường file `model_file`, tối đa `25MB`)
  - `POST /api/admin/ai-models/:id/activate`
  - `GET /api/admin/ai-models/segment-stats`
  - `GET /api/admin/ai-models/feedback-export?format=csv|json`
  - `POST /api/admin/ai-models/maintenance`

Chi tiết request/response/error envelope chuẩn xem tại [API_CONTRACTS.md](./API_CONTRACTS.md).

---

## 6. Lệnh kiểm thử trước khi commit / push

- **Người 1 (`ai-media-service`):**
  ```powershell
  pytest -q   # chạy trong thư mục ai-media-service
  ```
- **Người 3 (`frontend`):**
  ```powershell
  npm --prefix frontend run build
  ```
- **Kiểm tra toàn hệ thống:**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File .\.agents\skills\ksquare-dev-ops\scripts\check-all.ps1 -BuildFrontend
  ```
