import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MediaCard from '../MediaCard';
import RecommendationNotice from './RecommendationNotice';
import useAuthStore from '../../store/authStore';
import usePlayerStore from '../../store/usePlayerStore';
import { listRecommendations } from '../../services/mediaApi';
import { normalizeMediaItem } from '../../services/catalogApi';
import { MOOD_LABELS, MOOD_META, normalizeMoodLabel } from '../../constants/smartMood';
import '../../assets/css/smartMood.css';

const PROMPT_MAX = 255;
const EXAMPLES = [
  'Nhạc chạy bộ buổi sáng',
  'Chill cuối tuần ở quán cafe',
  'Ngày mưa buồn sâu lắng',
  'Nhạc nhẹ tập trung học bài'
];

/**
 * Khối "Smart Mood AI" trên trang Khám phá:
 * - Tự động gợi ý ngay khi mở (không để trống)
 * - Chọn nhanh 4 phân khúc tâm trạng AI kèm mô tả trực quan
 * - Nhập câu mô tả tự nhiên bằng tiếng Việt
 * - Nút "Phát tất cả" + lưới cân đối 4 cột (8 bài = 2 hàng khít) + phản hồi Hợp gu / Chưa hợp
 */
export default function SmartMoodPanel() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { playSong } = usePlayerStore();
  const hasPremium = Boolean(user?.isPremium || user?.role === 'ADMIN');

  const [mood, setMood] = useState('');
  const [prompt, setPrompt] = useState('');
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [context, setContext] = useState({ mood: '', prompt: '' });

  const run = useCallback(async (nextMood, nextPrompt) => {
    setState((prev) => ({ ...prev, status: 'loading', error: '' }));
    try {
      const data = await listRecommendations({
        mood: nextMood || undefined,
        prompt: nextPrompt || undefined,
        limit: 8
      });
      setContext({ mood: nextMood, prompt: nextPrompt });
      setState({ status: 'done', data, error: '' });
    } catch (error) {
      setState({
        status: 'error',
        data: null,
        error: error.message || 'Không tải được gợi ý AI. Vui lòng thử lại.'
      });
    }
  }, []);

  useEffect(() => {
    run('', '');
  }, [run]);

  const pickMood = (code) => {
    const next = mood === code ? '' : code;
    setMood(next);
    run(next, prompt.trim());
  };

  const submit = (event) => {
    event.preventDefault();
    run(mood, prompt.trim());
  };

  const useExample = (text) => {
    setPrompt(text);
    run(mood, text);
  };

  const items = state.data?.items || [];
  const effectiveMood = normalizeMoodLabel(state.data?.targetMood) || normalizeMoodLabel(context.mood);
  const loading = state.status === 'loading';

  const handlePlayAll = () => {
    if (!items.length) return;
    const normalized = items.map(normalizeMediaItem);
    const playable = normalized.filter((t) => !t.isPremium || hasPremium);
    if (!playable.length) {
      navigate('/plans');
      return;
    }
    playSong(playable[0], playable);
  };

  return (
    <section className="sm-panel-card" id="smart-mood">
      <div className="sm-panel-top">
        <div>
          <span className="sm-ai-eyebrow">AI SMART MOOD · PHÂN TÍCH 53 ĐẶC TRƯNG ÂM THANH</span>
          <h2 className="sm-panel-heading">
            Bạn đang cảm thấy <span className="text-pink">thế nào?</span>
          </h2>
          <p className="sm-panel__lead">
            Chọn nhanh một tâm trạng bên dưới hoặc gõ cảm xúc bằng tiếng Việt — hệ thống AI sẽ chọn nhạc đúng gu và học dần từ đánh giá của bạn.
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="sm-play-all-btn"
            onClick={handlePlayAll}
            disabled={loading}
          >
            <img src="/Play.svg" alt="" />
            <span>Phát danh sách này</span>
          </button>
        )}
      </div>

      <div className="sm-moods" role="group" aria-label="Chọn tâm trạng">
        {MOOD_LABELS.map((code) => {
          const meta = MOOD_META[code];
          const active = mood === code;
          return (
            <button
              type="button"
              key={code}
              data-mood={code}
              className={`sm-mood ${active ? 'is-active' : ''}`}
              style={{ '--mood-color': meta.color }}
              onClick={() => pickMood(code)}
              aria-pressed={active}
              disabled={loading}
            >
              <div className="sm-mood__head">
                <span className="sm-mood__dot" aria-hidden="true" />
                <span className="sm-mood__name">{meta.label}</span>
              </div>
              <span className="sm-mood__hint">{meta.hint}</span>
            </button>
          );
        })}
      </div>

      <form className="sm-prompt" onSubmit={submit}>
        <div className="sm-prompt__input-wrap">
          <img
            src="/search.svg"
            alt=""
            aria-hidden="true"
            style={{ width: '16px', height: '16px', opacity: 0.72, filter: 'brightness(0) invert(1)', flexShrink: 0 }}
          />
          <input
            type="text"
            className="sm-prompt__input"
            value={prompt}
            maxLength={PROMPT_MAX}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Mô tả không khí bạn muốn nghe (vd: nhạc nhẹ học bài, chạy bộ sáng, ballad đêm mưa...)"
            aria-label="Mô tả tâm trạng bằng lời"
          />
          {prompt && (
            <button
              type="button"
              className="sm-prompt__clear"
              onClick={() => { setPrompt(''); run(mood, ''); }}
              title="Xóa mô tả"
            >
              ×
            </button>
          )}
        </div>
        <button type="submit" className="sm-prompt__submit" disabled={loading}>
          {loading ? 'AI đang phân tích…' : 'Gợi ý cho tôi'}
        </button>
      </form>

      <div className="sm-examples">
        <span className="sm-examples__label">Gợi ý nhanh:</span>
        {EXAMPLES.map((text) => (
          <button
            type="button"
            key={text}
            className={`sm-example ${prompt === text ? 'is-active' : ''}`}
            onClick={() => useExample(text)}
            disabled={loading}
          >
            {text}
          </button>
        ))}
      </div>

      {state.status === 'error' && <div className="sm-error" role="alert">{state.error}</div>}

      {loading && (
        <div className="sm-grid-4">
          {Array(8).fill(0).map((_, idx) => (
            <div key={idx} className="sm-skeleton-card" />
          ))}
        </div>
      )}

      {state.status === 'done' && (
        <div className="sm-results">
          <RecommendationNotice
            strategy={state.data?.strategy}
            overrideReason={state.data?.overrideReason}
            targetMood={state.data?.targetMood}
          />
          {items.length === 0 ? (
            <p className="sm-empty">Chưa tìm thấy bài hát phù hợp. Hãy thử chọn tâm trạng khác nhé.</p>
          ) : (
            <div className="sm-grid-4">
              {items.map((item) => (
                <MediaCard
                  key={item.id}
                  media={item}
                  queue={items}
                  recommendation={{
                    strategy: state.data?.strategy,
                    moodContext: effectiveMood || item.mood_label,
                    promptText: context.prompt
                  }}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
