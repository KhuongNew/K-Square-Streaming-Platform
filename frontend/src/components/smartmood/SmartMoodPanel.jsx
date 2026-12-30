import React, { useCallback, useState } from 'react';
import MediaCard from '../MediaCard';
import RecommendationNotice from './RecommendationNotice';
import { listRecommendations } from '../../services/mediaApi';
import { MOOD_LABELS, MOOD_META, normalizeMoodLabel } from '../../constants/smartMood';
import '../../assets/css/smartMood.css';

const PROMPT_MAX = 255;
const EXAMPLES = ['Nhạc chạy bộ buổi sáng', 'Chill cuối tuần ở cafe', 'Ngày mưa buồn', 'Học bài tập trung'];

/**
 * Khối "Smart Mood" trang Khám phá:
 *  - Thanh 4 tâm trạng (lọc theo mood_label)
 *  - Ô nhập prompt tự nhiên (backend giải mã từ khóa Việt/Anh)
 *  - Kết quả kèm lý do gợi ý + 👍/👎 + thông báo Ghi đè tri thức khi có.
 */
export default function SmartMoodPanel() {
  const [mood, setMood] = useState('');
  const [prompt, setPrompt] = useState('');
  const [state, setState] = useState({ status: 'idle', data: null, error: '' });
  // Ngữ cảnh của lần tìm cuối — dùng cho feedback (không đổi khi người dùng đang gõ lại).
  const [context, setContext] = useState({ mood: '', prompt: '' });

  const run = useCallback(async (nextMood, nextPrompt) => {
    setState((prev) => ({ ...prev, status: 'loading', error: '' }));
    try {
      const data = await listRecommendations({ mood: nextMood || undefined, prompt: nextPrompt, limit: 8 });
      setContext({ mood: nextMood, prompt: nextPrompt });
      setState({ status: 'done', data, error: '' });
    } catch (error) {
      setState({ status: 'error', data: null, error: error.message || 'Không tải được gợi ý. Vui lòng thử lại.' });
    }
  }, []);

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

  return (
    <section className="dc-section sm-panel" id="smart-mood">
      <div className="dc-section__header">
        <h2 className="dc-section__title">Smart <span className="dc-pink">Mood</span></h2>
      </div>
      <p className="sm-panel__lead">
        Chọn tâm trạng hoặc mô tả bằng lời — AI sẽ phân tích âm thanh và gợi ý bài hợp với bạn.
      </p>

      <div className="sm-moods" role="group" aria-label="Chọn tâm trạng">
        {MOOD_LABELS.map((code) => {
          const meta = MOOD_META[code];
          const active = mood === code;
          return (
            <button
              type="button"
              key={code}
              className={`sm-mood ${active ? 'is-active' : ''}`}
              style={{ '--mood-color': meta.color }}
              onClick={() => pickMood(code)}
              aria-pressed={active}
              disabled={loading}
            >
              <span className="sm-mood__name">{meta.label}</span>
              <span className="sm-mood__hint">{meta.hint}</span>
            </button>
          );
        })}
      </div>

      <form className="sm-prompt" onSubmit={submit}>
        <input
          type="text"
          className="sm-prompt__input"
          value={prompt}
          maxLength={PROMPT_MAX}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ví dụ: nhạc nhẹ để học bài, nhạc sôi động đi gym…"
          aria-label="Mô tả tâm trạng bằng lời"
        />
        <button type="submit" className="dc-btn dc-btn--pink" disabled={loading}>
          {loading ? 'Đang tìm…' : 'Gợi ý cho tôi'}
        </button>
      </form>
      <div className="sm-examples">
        <span>Thử nhanh:</span>
        {EXAMPLES.map((text) => (
          <button type="button" key={text} className="sm-example" onClick={() => useExample(text)} disabled={loading}>
            {text}
          </button>
        ))}
      </div>

      {state.status === 'error' && <div className="sm-error" role="alert">{state.error}</div>}

      {state.status === 'done' && (
        <div className="sm-results">
          <RecommendationNotice
            strategy={state.data?.strategy}
            overrideReason={state.data?.overrideReason}
            targetMood={state.data?.targetMood}
          />
          {items.length === 0 ? (
            <p className="sm-empty">Chưa có bài hát phù hợp. Hãy thử tâm trạng khác nhé.</p>
          ) : (
            <div className="dc-grid">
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
