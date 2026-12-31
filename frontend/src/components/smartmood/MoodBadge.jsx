import React from 'react';
import { getMoodMeta, formatPercent, isLowConfidence } from '../../constants/smartMood';
import '../../assets/css/smartMood.css';

/**
 * Nhãn tâm trạng do AI dự đoán (mood_label + mood_confidence).
 * - Không có nhãn hợp lệ -> không render gì (bài chưa được phân tích).
 * - Độ tin cậy < 60%: hiện dấu "?" mờ để người nghe biết nhãn chưa chắc chắn.
 */
export default function MoodBadge({ mood, confidence, showConfidence = false, size = 'sm', className = '' }) {
  const meta = getMoodMeta(mood);
  if (!meta) return null;

  const low = isLowConfidence(confidence);
  const hasConfidence = confidence !== null && confidence !== undefined && confidence !== '';
  const title = hasConfidence
    ? `${meta.label} — độ tin cậy ${formatPercent(confidence)}${low ? ' (thấp)' : ''}`
    : meta.label;

  return (
    <span
      className={`sm-badge sm-badge--${size} ${low ? 'sm-badge--low' : ''} ${className}`}
      style={{ '--mood-color': meta.color }}
      title={title}
    >
      <span className="sm-badge__dot" aria-hidden="true" />
      <span className="sm-badge__text">{meta.short}</span>
      {showConfidence && hasConfidence && (
        <span className="sm-badge__conf">{formatPercent(confidence)}</span>
      )}
    </span>
  );
}
