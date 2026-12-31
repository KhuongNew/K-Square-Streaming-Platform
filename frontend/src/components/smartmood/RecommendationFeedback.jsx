import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../../store/authStore';
import { useToast } from '../ToastProvider';
import { submitRecommendationFeedback } from '../../services/mediaApi';
import { FEEDBACK_TYPES, normalizeMoodLabel } from '../../constants/smartMood';
import '../../assets/css/smartMood.css';

/**
 * Nút 👍 Hợp gu / 👎 Không hợp gu — gửi bộ ba (Ngữ cảnh -> Hành động -> Kết quả)
 * lên POST /api/media/:id/recommendation-feedback.
 *
 * Khách chưa đăng nhập: chuyển tới /login (backend dùng requireAuth).
 * Việc chống đầu độc dữ liệu (cooldown/burst/flip) do backend gắn cờ, UI chỉ báo
 * "đã ghi nhận" để không lộ cơ chế.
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
      navigate('/login', { state: { message: 'Vui lòng đăng nhập để đánh giá gợi ý' } });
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
          ? 'Cảm ơn! Mình sẽ gợi ý nhiều bài hợp gu bạn hơn.'
          : 'Đã ghi nhận. Mình sẽ cải thiện gợi ý cho bạn.',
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
        title="Hợp gu"
      >
        <span aria-hidden="true">👍</span>{!compact && ' Hợp gu'}
      </button>
      <button
        type="button"
        className={`sm-feedback__btn ${sent === FEEDBACK_TYPES.DISLIKE ? 'is-on is-dislike' : ''}`}
        onClick={(e) => submit(e, FEEDBACK_TYPES.DISLIKE)}
        disabled={busy}
        aria-pressed={sent === FEEDBACK_TYPES.DISLIKE}
        title="Không hợp gu"
      >
        <span aria-hidden="true">👎</span>{!compact && ' Không hợp gu'}
      </button>
    </div>
  );
}
