# Hướng dẫn Đánh giá trực tuyến (Online) — trước/sau khi nạp .sav v2

Mục tiêu: có **minh chứng sống động** về việc cập nhật tri thức `.sav` v2 và đo lường tỷ lệ `LIKE / (LIKE + DISLIKE)` theo 4 phân khúc tâm trạng.

## 1. Nguyên tắc đo
- Số liệu ở `/admin/ai-models` → tab **Thống kê** là **lũy kế**, chỉ tính bản ghi sạch (`is_poison_suspect = 0`).
- Vì vậy phải **lưu mốc trước khi kích hoạt v2**. Giai đoạn "sau" = lũy kế hiện tại − mốc đã lưu.
- Mỗi phân khúc cần **≥ 10 phản hồi sạch ở mỗi giai đoạn** mới nên đưa vào kết luận.
- Backend chặn phản hồi spam: cùng bài trong 60 giây, quá 15 phản hồi/phút, đổi 👍↔👎 trong 2 giây. Khi nhập thủ công hãy dùng nhiều tài khoản và nhiều bài khác nhau, không bấm dồn dập.

## 2. Quy trình
1. Đăng nhập Admin → **AI Models** → tab Phiên bản: xác nhận **v1.0.0** đang active, RAM đã nạp.
2. Cho một nhóm người nghe thử (Khám phá → chọn tâm trạng/nhập prompt → bấm 👍/👎). Mỗi phân khúc nên có ≥ 10 phản hồi.
3. Tab **Thống kê** → khối "Đánh giá trực tuyến" → bấm **Lưu mốc "trước v2"**. Chụp màn hình 4 thẻ phân khúc (bằng chứng A).
4. Tab Phiên bản → Upload `ksquare_mood_svm_rbf_v2.sav` (SHA-256 `cd97fd1d17c5b6640d226aee441973eb92cec8257211f0a0f7cfbd18a12833e0`) → **Kích hoạt nóng**. Chụp màn hình RAM đã đổi sang v2 (bằng chứng B).
5. Lặp lại bước 2 với v2 (≥ 10 phản hồi/phân khúc).
6. Tab Thống kê → xem bảng so sánh, bấm **Xuất CSV so sánh**, chụp màn hình (bằng chứng C).
7. Thử **Rollback** về v1 rồi kích hoạt lại v2, kiểm tra không phải khởi động lại container (bằng chứng D). Thử nút **Bảo trì**.

## 3. Lưu ý khi trình bày
- Ghi rõ nguồn: phản hồi từ nhóm thử nghiệm nội bộ (có kiểm soát), không phải người dùng thật quy mô lớn.
- File v2 hiện đóng gói sẵn có `feedback_stats` toàn 0 (chưa dùng feedback để huấn luyện) và CV accuracy 86.94% so với 87.69% của v1. Không nên viết "v2 cải thiện nhờ feedback" nếu chưa chạy `retrain_v2_from_feedback.py` với CSV thật.
- Nếu muốn có v2 tái huấn luyện thật: xuất **CSV sạch** ở tab Thống kê → chạy `python smart_mood_ml/retrain_v2_from_feedback.py --feedback-csv <file> --version v2.0.0`.
- Mốc "trước" lưu trong trình duyệt (localStorage) của máy Admin đó: dùng cùng một trình duyệt cho đến khi xong, và xuất CSV để lưu kết quả.
