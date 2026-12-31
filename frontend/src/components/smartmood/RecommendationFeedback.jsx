import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../../store/authStore';
import { useToast } from '../ToastProvider';
import { submitRecommendationFeedback } from '../../services/mediaApi';
import { FEEDBACK_TYPES, normalizeMoodLabel } from '../../constants/smartMood';
import '../../assets/css/smartMood.css';

function ThumbUpIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
    </svg>
  );
}

function ThumbDownIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17" />
    </svg>
  );
}

/**
 * Nút phản hồi gợi ý AI: "Hợp gu" / "Chưa hợp" dùng icon line trắng đen đồng bộ hệ thống.
 */
export default function RecommendationFeedback({
  mediaId,
  moodContext,
  promptText,
  strategyUsed,
  compact = false
}) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((state) => state.user);
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event, feedbackType) => {
    event.stopPropagation();
    if (!user) {
      navigate('/login', { state: { message: 'Vui lòng đăng nhập để đánh giá gợi ý AI' } });
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await submitRecommendationFeedback(mediaId, {
        feedbackType,
        moodContext: normalizeMoodLabel(moodContext) || undefined,
        promptText,
        strategyUsed
      });
      setSent(feedbackType);
      notify(
        feedbackType === FEEDBACK_TYPES.LIKE
          ? 'Đã ghi nhận Hợp gu! AI sẽ ưu tiên gợi ý nhạc tương tự cho bạn.'
          : 'Đã ghi nhận! AI sẽ điều chỉnh để gợi ý chuẩn gu bạn hơn.',
        'success'
      );
    } catch (error) {
      if (error.status === 401) {
        navigate('/login');
      } else {
        notify(error.message || 'Không gửi được phản hồi', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`sm-feedback ${compact ? 'sm-feedback--compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`sm-feedback__btn ${sent === FEEDBACK_TYPES.LIKE ? 'is-on is-like' : ''}`}
        onClick={(e) => submit(e, FEEDBACK_TYPES.LIKE)}
        disabled={busy}
        aria-pressed={sent === FEEDBACK_TYPES.LIKE}
        title="Đánh dấu gợi ý này hợp gu của bạn"
      >
        <ThumbUpIcon />
        <span>{sent === FEEDBACK_TYPES.LIKE ? 'Đã thích' : 'Hợp gu'}</span>
      </button>
      <button
        type="button"
        className={`sm-feedback__btn ${sent === FEEDBACK_TYPES.DISLIKE ? 'is-on is-dislike' : ''}`}
        onClick={(e) => submit(e, FEEDBACK_TYPES.DISLIKE)}
        disabled={busy}
        aria-pressed={sent === FEEDBACK_TYPES.DISLIKE}
        title="Gợi ý này chưa hợp tâm trạng hiện tại"
      >
        <ThumbDownIcon />
        <span>{sent === FEEDBACK_TYPES.DISLIKE ? 'Đã báo' : 'Chưa hợp'}</span>
      </button>
    </div>
  );
}
