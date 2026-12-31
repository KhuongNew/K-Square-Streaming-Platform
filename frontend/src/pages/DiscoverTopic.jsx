import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import {
  getDiscoverCollection,
  getDiscoverTopic,
  normalizeMediaItem
} from '../services/catalogApi';
import { resolveApiUrl } from '../services/apiClient';
import '../assets/css/Discover.css';

export default function DiscoverTopic() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((s) => s.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  const [topic, setTopic] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeCollectionSlug, setActiveCollectionSlug] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getDiscoverTopic(slug)
      .then((data) => {
        if (!cancelled) setTopic(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Không tải được chủ đề');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const handlePlayCollection = async (e, colSlug) => {
    e.stopPropagation();
    if (activeCollectionSlug === colSlug && currentSong) {
      setPlaying(!isPlaying);
      return;
    }
    try {
      const col = await getDiscoverCollection(colSlug);
      const hasPremium = user?.isPremium || user?.role === 'ADMIN';
      const tracks = (col.tracks || []).map(normalizeMediaItem);
      const playable = tracks.filter((t) => !t.isPremium || hasPremium);
      if (!playable.length) {
        notify('Chưa có bài hát khả dụng trong danh sách này.', 'info');
        return;
      }
      setActiveCollectionSlug(colSlug);
      playSong(playable[0], playable);
    } catch (err) {
      notify(err?.message || 'Không phát được danh sách này.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="dc-v2-page">
        <div className="dc-v2-loading">Đang tải chủ đề...</div>
      </div>
    );
  }

  if (error || !topic) {
    return (
      <div className="dc-v2-page">
        <div className="dc-v2-error">
          <p>{error || 'Không tìm thấy chủ đề.'}</p>
          <Link to="/discover" className="dc-v2-back-btn">Quay lại Khám phá</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="dc-v2-page">
      <div className="dc-v2-topic-head">
        <Link to="/discover" className="dc-v2-breadcrumb">← Khám phá</Link>
        <h1 className="dc-v2-page-title">{topic.name}</h1>
      </div>

      <div className="dc-v2-topic-grid">
        {(topic.collections || []).map((col) => {
          const isThisPlaying = activeCollectionSlug === col.slug && isPlaying;
          return (
            <div
              key={col.slug}
              className="dc-v2-square-card"
              onClick={() => navigate(`/discover/collection/${col.slug}`)}
            >
              <div className="dc-v2-square-cover-wrap">
                <img
                  src={resolveApiUrl(col.coverUrl) || '/album.svg'}
                  alt={col.title}
                  className="dc-v2-square-cover"
                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                />
                <span className="dc-v2-cover-overlay-title">{col.title}</span>
                <button
                  type="button"
                  className={`dc-v2-hover-play ${isThisPlaying ? 'is-active' : ''}`}
                  onClick={(e) => handlePlayCollection(e, col.slug)}
                  title={isThisPlaying ? 'Tạm dừng' : 'Phát danh sách'}
                  aria-label={isThisPlaying ? 'Tạm dừng' : 'Phát danh sách'}
                >
                  <img src={isThisPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                </button>
              </div>
              <h3 className="dc-v2-card-title" title={col.title}>{col.title}</h3>
              <p className="dc-v2-card-sub" title={col.subtitle}>{col.subtitle}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
