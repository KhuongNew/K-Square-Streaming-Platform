import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import SongTable from '../components/SongTable';
import {
  getDiscoverCollection,
  normalizeMediaItem
} from '../services/catalogApi';
import { resolveApiUrl } from '../services/apiClient';
import { addMediaToDefaultPlaylist, getFavoriteIds } from '../services/userLibraryApi';
import '../assets/css/album.css';
import '../assets/css/Discover.css';

export default function DiscoverCollection() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((s) => s.user);
  const { currentSong, isPlaying, playSong, shuffle, toggleShuffle } = usePlayerStore();

  const [collection, setCollection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [favoritedIds, setFavoritedIds] = useState([]);

  useEffect(() => {
    if (!user) {
      setFavoritedIds([]);
      return;
    }
    getFavoriteIds().then((ids) => setFavoritedIds(ids.map(Number))).catch(() => {});
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getDiscoverCollection(slug)
      .then((data) => {
        if (!cancelled) {
          setCollection({
            ...data,
            cover: resolveApiUrl(data.coverUrl) || '/album.svg',
            tracks: (data.tracks || []).map(normalizeMediaItem)
          });
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Không tải được danh sách phát');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const handlePlayAll = () => {
    if (!collection?.tracks?.length) return;
    const hasPremium = user?.isPremium || user?.role === 'ADMIN';
    const playable = collection.tracks.filter((t) => !t.isPremium || hasPremium);
    if (!playable.length) {
      navigate('/plans');
      return;
    }
    playSong(playable[0], playable);
  };

  const handleShufflePlay = () => {
    if (!collection?.tracks?.length) return;
    const hasPremium = user?.isPremium || user?.role === 'ADMIN';
    const playable = collection.tracks.filter((t) => !t.isPremium || hasPremium);
    if (!playable.length) {
      navigate('/plans');
      return;
    }
    if (!shuffle) toggleShuffle();
    const randomTrack = playable[Math.floor(Math.random() * playable.length)];
    playSong(randomTrack, playable);
  };

  const handleAddToPlaylist = async (track) => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(track.id);
      notify(`Đã thêm "${track.title}" vào playlist.`, 'success');
    } catch (err) {
      notify(err?.message || 'Không thêm được vào playlist', 'error');
    }
  };

  if (loading) {
    return (
      <div className="ad-detail-page">
        <div className="dc-v2-loading">Đang tải danh sách bài hát...</div>
      </div>
    );
  }

  if (error || !collection) {
    return (
      <div className="ad-detail-page">
        <div className="dc-v2-error">
          <p>{error || 'Không tìm thấy danh sách phát.'}</p>
          <Link to="/discover" className="dc-v2-back-btn">Quay lại Khám phá</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="ad-detail-page">
      <div
        className="ad-header"
        style={{
          backgroundImage: `url('${collection.cover}')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center'
        }}
      >
        <div className="ad-header__overlay" />
        <div className="ad-header__content">
          <img
            src={collection.cover}
            alt={collection.title}
            className="ad-header__cover"
            onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
          />
          <div className="ad-header__meta">
            <Link to="/discover" className="dc-v2-breadcrumb" style={{ marginBottom: '8px' }}>
              ← Khám phá
            </Link>
            <span className="ad-badge ad-badge--album">PLAYLIST CHỌN LỌC</span>
            <h1 className="ad-header__title">{collection.title}</h1>
            <p className="ad-header__description">{collection.subtitle}</p>
            <div className="ad-header__stats">
              <span className="ad-header__stat-item">{collection.tracks.length} bài hát</span>
            </div>
            <div className="ad-header__actions">
              <button type="button" className="ad-btn ad-btn--pink ad-btn--large" onClick={handlePlayAll}>
                <img src="/Play.svg" alt="" className="btn-inline-icon" />
                Phát tất cả
              </button>
              <button type="button" className="ad-btn ad-btn--outline ad-btn--large" onClick={handleShufflePlay}>
                <img src="/Shuffle.svg" alt="" className="btn-inline-icon" />
                Trộn bài
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="ad-track-list-section">
        <div className="ad-track-list-header">
          <span className="ad-track-list-title">Danh sách bài hát</span>
        </div>
        <SongTable
          songs={collection.tracks}
          currentTrackId={currentSong?.id}
          isPlaying={isPlaying}
          initialFavoritedIds={favoritedIds}
          onAddPlaylist={handleAddToPlaylist}
          onViewDetail={(t) => navigate(`/media/${t.id}`)}
          tableClassName="st"
          showArtistColumn={true}
        />
      </div>
    </div>
  );
}
