/**
 * Smart Mood — hằng số dùng chung cho toàn bộ Frontend (Frozen Contract).
 *
 * Đồng bộ 100% với:
 *  - media-core-service/src/constants/smartMood.constants.js
 *  - Tài liệu 01, Bảng 1.1 (4 mã nhãn tâm trạng, chiến lược giải thích UI)
 *  - Tài liệu 03, Bảng 3.3 (4 mã strategy)
 *
 * KHÔNG tự ý đổi mã nhãn / mã strategy ở đây: các mã này là hợp đồng chung
 * giữa script train (Người 1), DB/API (Người 2) và UI (Người 3).
 */

/** 4 mã nhãn tâm trạng chuẩn (mood_label). */
export const MOOD_LABELS = Object.freeze([
  'ENERGETIC',
  'HAPPY_CHILL',
  'SAD_BALLAD',
  'FOCUS_ACOUSTIC'
]);

/** Ngưỡng tin cậy: dưới ngưỡng này hệ thống kích hoạt Ghi đè tri thức. */
export const MOOD_CONFIDENCE_THRESHOLD = 0.6;

/** Giới hạn file .sav upload (khớp MAX_AI_MODEL_UPLOAD_MB = 25 ở backend). */
export const MAX_AI_MODEL_UPLOAD_MB = 25;
export const MAX_AI_MODEL_UPLOAD_BYTES = MAX_AI_MODEL_UPLOAD_MB * 1024 * 1024;

/** Phiên bản scikit-learn được ghim cứng cho file .sav. */
export const PINNED_SKLEARN_VERSION = '1.5.2';

/**
 * Metadata hiển thị cho từng phân khúc tâm trạng.
 * - label:    tên tiếng Việt đầy đủ theo Bảng 1.1
 * - short:    tên ngắn dùng cho badge / thanh 4 tâm trạng
 * - hint:     mô tả một dòng cho tooltip / thẻ thống kê
 * - color:    màu nhận diện (dùng cho viền, progress, badge)
 * - keywords: ví dụ từ khóa Prompt (Việt/Anh) được backend giải mã
 */
export const MOOD_META = Object.freeze({
  ENERGETIC: {
    code: 'ENERGETIC',
    label: 'Sôi động / Vận động',
    short: 'Sôi động',
    hint: 'Nhịp nhanh, năng lượng cao — tập gym, chạy bộ',
    color: '#ff6b3d',
    keywords: ['gym', 'chạy bộ', 'workout', 'sôi động']
  },
  HAPPY_CHILL: {
    code: 'HAPPY_CHILL',
    label: 'Tích cực / Thư giãn',
    short: 'Thư giãn',
    hint: 'Vui tươi, nhẹ nhàng — cafe, chill cuối tuần',
    color: '#10b981',
    keywords: ['chill', 'vui', 'thư giãn', 'cafe']
  },
  SAD_BALLAD: {
    code: 'SAD_BALLAD',
    label: 'Trữ tình / Lắng đọng',
    short: 'Lắng đọng',
    hint: 'Chậm, sâu lắng — ngày mưa, ballad',
    color: '#0e9eef',
    keywords: ['buồn', 'mưa', 'ballad', 'tâm trạng']
  },
  FOCUS_ACOUSTIC: {
    code: 'FOCUS_ACOUSTIC',
    label: 'Tập trung / Mộc',
    short: 'Tập trung',
    hint: 'Acoustic, ít lời — học bài, làm việc, code',
    color: '#a78bfa',
    keywords: ['tập trung', 'học bài', 'code', 'acoustic']
  }
});

/**
 * 5 mã strategy mà GET /api/media/recommendations có thể trả về.
 * (4 mã theo PRD + PERSONALIZED là nhánh gợi ý cá nhân hóa có sẵn.)
 */
export const STRATEGIES = Object.freeze({
  AI_PROACTIVE_KNN: 'AI_PROACTIVE_KNN',
  PERSONALIZED: 'PERSONALIZED',
  KNOWLEDGE_OVERRIDE_COLD_START: 'KNOWLEDGE_OVERRIDE_COLD_START',
  KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE: 'KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE',
  KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK: 'KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK'
});

/**
 * Metadata hiển thị cho từng strategy.
 * - isOverride: true nếu là kịch bản Ghi đè tri thức (UI hiện thông báo nhẹ —
 *   vai trò "Giảm thiểu sai sót thông minh" của Trải nghiệm thông minh, C3-1).
 */
export const STRATEGY_META = Object.freeze({
  AI_PROACTIVE_KNN: {
    code: 'AI_PROACTIVE_KNN',
    label: 'AI gợi ý chủ động (kNN Euclidean)',
    short: 'kNN',
    isOverride: false,
    tone: 'ai'
  },
  PERSONALIZED: {
    code: 'PERSONALIZED',
    label: 'Gợi ý cá nhân hóa theo lịch sử nghe',
    short: 'Cá nhân hóa',
    isOverride: false,
    tone: 'neutral'
  },
  KNOWLEDGE_OVERRIDE_COLD_START: {
    code: 'KNOWLEDGE_OVERRIDE_COLD_START',
    label: 'Ghi đè tri thức — Cold Start (danh sách phổ biến)',
    short: 'Cold Start',
    isOverride: true,
    tone: 'override'
  },
  KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE: {
    code: 'KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE',
    label: 'Ghi đè tri thức — Độ tin cậy thấp / prompt không khớp',
    short: 'Độ tin cậy thấp',
    isOverride: true,
    tone: 'override'
  },
  KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK: {
    code: 'KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK',
    label: 'Ghi đè tri thức — AI quá tải / chưa nạp model (thịnh hành)',
    short: 'Fallback dịch vụ',
    isOverride: true,
    tone: 'override'
  }
});

/** Loại phản hồi 👍 Hợp gu / 👎 Không hợp gu. */
export const FEEDBACK_TYPES = Object.freeze({
  LIKE: 'LIKE',
  DISLIKE: 'DISLIKE'
});

/** Lý do một bản ghi feedback bị gắn cờ is_poison_suspect = 1. */
export const POISON_REASON_LABELS = Object.freeze({
  COOLDOWN_60S: 'Gửi lặp cùng bài < 60 giây',
  BURST_RATE: 'Gửi > 15 phản hồi / phút',
  FLIP_SPAM: 'Đảo chiều 👍/👎 liên tục < 2 giây'
});

/* ───────────── Helpers ───────────── */

/** Chuẩn hóa mã nhãn về dạng chuẩn hoặc null nếu không hợp lệ. */
export function normalizeMoodLabel(value) {
  const code = String(value || '').trim().toUpperCase();
  return MOOD_LABELS.includes(code) ? code : null;
}

/** Lấy metadata của một nhãn tâm trạng (null nếu không hợp lệ). */
export function getMoodMeta(value) {
  const code = normalizeMoodLabel(value);
  return code ? MOOD_META[code] : null;
}

/** Lấy metadata của một strategy (rơi về PERSONALIZED nếu không nhận ra). */
export function getStrategyMeta(value) {
  return STRATEGY_META[String(value || '').trim()] || null;
}

/** 0.8731 -> "87%"; null/NaN -> "—". */
export function formatPercent(value, digits = 0) {
  const number = Number(value);
  if (value === null || value === undefined || !Number.isFinite(number)) return '—';
  return `${(number * 100).toFixed(digits)}%`;
}

/** Độ tin cậy dưới ngưỡng 0.60? (dùng để hiện cảnh báo nhẹ trên UI) */
export function isLowConfidence(confidence) {
  const number = Number(confidence);
  return Number.isFinite(number) && number < MOOD_CONFIDENCE_THRESHOLD;
}
