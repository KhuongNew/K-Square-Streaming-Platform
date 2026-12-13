# K-Square Remote Kaggle / Colab AI Lyrics Session Guide

## Kiến trúc tổng quan

`ai-media-service` chạy nhẹ hoàn toàn trong Docker (không cần PyTorch, Whisper, Demucs hay GPU local):

1. **`DIRECT_LRC` (bài đã có lời đồng bộ trên LRCLib)**:
   - `ai-media-service` xử lý trực tiếp tại local trong `< 1s`, tạo `LRC / SRT / VTT / JSON`, **không cần mở Kaggle hay Colab**.
2. **`ALIGN_EXTERNAL_LYRICS` / `AI_ONLY` (bài chưa có lời đồng bộ)**:
   - `ai-media-service` gửi audio chunked (kèm SHA-256) qua **Cloudflare Quick Tunnel** lên notebook Kaggle hoặc Google Colab đang bật GPU (`T4` / `P100`).
   - Notebook chạy `faster-whisper` (và `demucs` nếu bật), trả JSON word-level timestamps có kiểm tra `X-Result-SHA256`, rồi `ai-media-service` thực hiện align/filter/format/persist bình thường.

## Cách chạy trên Kaggle hoặc Google Colab

1. Import một trong hai notebook:
   - Kaggle (T4 / P100): `ai-media-service/notebooks/ksquare_ai_session_kaggle.ipynb`
   - Google Colab (T4): `ai-media-service/notebooks/ksquare_ai_session_colab.ipynb`
2. Bật **GPU** và **Internet**.
3. Tạo Secret tên `KSQUARE_SESSION_KEY` (32–256 ký tự trong `[A-Za-z0-9_-]`).
4. Chạy tuần tự **Cell 1 → Cell 5**. Cell 5 sẽ in dòng:
   ```text
   URL Session API: https://xxxx.trycloudflare.com
   ```
5. Mở trang **Admin → AI Lyrics** trên K-Square (`http://localhost:5173/admin/ai-lyrics`):
   - Dán `Session Tunnel URL` và `Session Key`.
   - Chọn Whisper model (`medium`, `large-v3`, ...) và bật/tắt Demucs nếu cần.
   - Bấm **Save Connection** → **Test Connection**.
   - Key chỉ lưu trong RAM của `ai-media-service` (không ghi xuống disk/DB, không cần restart Docker khi đổi phiên).

## Ghi chú tạo lại notebook từ source

Khi sửa code trong `ai_lyric_system/remote_session/`, chạy lại:

```powershell
python ai-media-service/scripts/build_remote_session_notebooks.py
```
