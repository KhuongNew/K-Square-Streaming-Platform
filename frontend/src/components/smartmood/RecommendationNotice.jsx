import React from 'react';
import {
  getMoodMeta,
  getOverrideReasonText,
  getStrategyMeta
} from '../../constants/smartMood';
import '../../assets/css/smartMood.css';

/**
 * Thông báo nhẹ cho người nghe biết danh sách được tạo bằng chiến lược nào.
 * - Ghi đè tri thức (Knowledge Override): giọng "thông cảm", màu vàng.
 * - AI kNN / Cá nhân hóa: giọng "giải thích", màu xanh.
 */
export default function RecommendationNotice({ strategy, overrideReason, targetMood, className = '' }) {
  const meta = getStrategyMeta(strategy);
  if (!meta) return null;

  const mood = getMoodMeta(targetMood);
  const reasonText = getOverrideReasonText(overrideReason);

  let title;
  let body;
  if (meta.isOverride) {
    title = 'Gợi ý an toàn (Ghi đè tri thức)';
    body = reasonText || meta.label;
  } else if (meta.code === 'AI_PROACTIVE_KNN') {
    title = 'AI Smart Mood';
    body = mood
      ? `Xếp hạng theo độ tương đồng âm thanh (kNN Euclidean) cho tâm trạng "${mood.label}".`
      : 'Xếp hạng theo độ tương đồng âm thanh (kNN Euclidean).';
  } else {
    title = 'Gợi ý cá nhân hóa';
    body = 'Dựa trên lịch sử nghe và phản hồi của bạn.';
  }

  return (
    <div className={`sm-notice sm-notice--${meta.isOverride ? 'override' : meta.tone} ${className}`} role="status">
      <span className="sm-notice__icon" aria-hidden="true">{meta.isOverride ? '💡' : '✨'}</span>
      <div className="sm-notice__body">
        <strong>{title}</strong>
        <p>{body}</p>
      </div>
      <span className="sm-notice__tag">{meta.short}</span>
    </div>
  );
}
