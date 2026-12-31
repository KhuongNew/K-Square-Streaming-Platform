import React from 'react';
import {
  getMoodMeta,
  getOverrideReasonText,
  getStrategyMeta
} from '../../constants/smartMood';
import '../../assets/css/smartMood.css';

function SparkleLineIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
    </svg>
  );
}

function ShieldInfoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

/**
 * Thông báo trực quan giải thích chiến lược AI đang tạo danh sách gợi ý (icon trắng đen).
 */
export default function RecommendationNotice({ strategy, overrideReason, targetMood, className = '' }) {
  const meta = getStrategyMeta(strategy);
  if (!meta) return null;

  const mood = getMoodMeta(targetMood);
  const reasonText = getOverrideReasonText(overrideReason);

  let title;
  let body;
  let badgeText;
  if (meta.isOverride) {
    title = 'Cân bằng cảm xúc tự động (Ghi đè tri thức)';
    body = reasonText || 'Bạn vừa nghe nhiều bài lắng đọng liên tiếp — AI bổ sung nhạc nhẹ nhàng, tích cực hơn để cân bằng tâm trạng.';
    badgeText = 'Bảo vệ cảm xúc';
  } else if (meta.code === 'AI_PROACTIVE_KNN') {
    title = 'Gợi ý thông minh theo âm sắc (AI Smart Mood)';
    body = mood
      ? `Hệ thống phân tích 53 đặc trưng âm thanh và chọn các ca khúc hợp nhất với tâm trạng "${mood.label}".`
      : 'Hệ thống phân tích 53 đặc trưng âm thanh để tìm các ca khúc có sắc thái gần gu bạn nhất.';
    badgeText = 'AI kNN · 53D';
  } else {
    title = 'Gợi ý cá nhân hóa cho riêng bạn';
    body = 'Kết hợp lịch sử nghe gần đây, bài hát yêu thích và phản hồi Hợp gu của bạn.';
    badgeText = 'Cá nhân hóa';
  }

  return (
    <div className={`sm-notice sm-notice--${meta.isOverride ? 'override' : meta.tone} ${className}`} role="status">
      <div className="sm-notice__icon-wrap" aria-hidden="true">
        {meta.isOverride ? <ShieldInfoIcon /> : <SparkleLineIcon />}
      </div>
      <div className="sm-notice__body">
        <div className="sm-notice__head">
          <strong>{title}</strong>
          <span className="sm-notice__tag">{badgeText}</span>
        </div>
        <p>{body}</p>
      </div>
    </div>
  );
}
