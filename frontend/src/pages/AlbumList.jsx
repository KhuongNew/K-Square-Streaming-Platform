import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import '../assets/css/album.css';

// ─────────────────────────────────────────────
// ⚙️  ĐẶT true → dùng mock, false → gọi API thật
// ─────────────────────────────────────────────
const USE_MOCK = true;

// ─────────────────────────────────────────────
// MOCK DATA
// ─────────────────────────────────────────────
const MOCK_ALBUMS = [
  {
    id: 1,
    title: 'Starboy',
    artists: ['The Weeknd'],
    cover: 'https://picsum.photos/300/300?random=1',
    type: 'ALBUM',
    releaseDate: '2016-11-25',
    trackCount: 18,
    totalDuration: 3600,
    description: 'Starboy is the third studio album by Canadian singer The Weeknd.',
    tracks: [
      { id: 101, title: 'Starboy (feat. Daft Punk)', artist: 'The Weeknd', duration: 230, isPremium: false },
      { id: 102, title: 'Party Monster', artist: 'The Weeknd', duration: 249, isPremium: true },
      { id: 103, title: 'False Alarm', artist: 'The Weeknd', duration: 220, isPremium: false },
      { id: 104, title: 'Reminder', artist: 'The Weeknd', duration: 218, isPremium: true },
      { id: 105, title: 'Rockin\'', artist: 'The Weeknd', duration: 232, isPremium: false },
      { id: 106, title: 'Secrets', artist: 'The Weeknd', duration: 265, isPremium: true },
    ],
  },
  {
    id: 2,
    title: 'After Hours',
    artists: ['The Weeknd'],
    cover: 'https://picsum.photos/300/300?random=2',
    type: 'ALBUM',
    releaseDate: '2020-03-20',
    trackCount: 14,
    totalDuration: 3480,
    description: 'After Hours is the fourth studio album by The Weeknd.',
    tracks: [
      { id: 201, title: 'Alone Again', artist: 'The Weeknd', duration: 236, isPremium: false },
      { id: 202, title: 'Too Late', artist: 'The Weeknd', duration: 264, isPremium: true },
    ],
  },
  {
    id: 3,
    title: 'Dawn FM',
    artists: ['The Weeknd'],
    cover: 'https://picsum.photos/300/300?random=3',
    type: 'ALBUM',
    releaseDate: '2022-01-07',
    trackCount: 16,
    totalDuration: 3360,
    description: 'Dawn FM is the fifth studio album by The Weeknd.',
    tracks: [],
  },
  {
    id: 4,
    title: 'Thriller',
    artists: ['Michael Jackson'],
    cover: 'https://picsum.photos/300/300?random=4',
    type: 'ALBUM',
    releaseDate: '1982-11-30',
    trackCount: 9,
    totalDuration: 2700,
    description: 'Thriller is the sixth studio album by Michael Jackson.',
    tracks: [],
  },
  {
    id: 5,
    title: '1989',
    artists: ['Taylor Swift'],
    cover: 'https://picsum.photos/300/300?random=5',
    type: 'ALBUM',
    releaseDate: '2014-10-27',
    trackCount: 13,
    totalDuration: 3180,
    description: '1989 is the fifth studio album by Taylor Swift.',
    tracks: [],
  },
  {
    id: 6,
    title: 'Midnights',
    artists: ['Taylor Swift'],
    cover: 'https://picsum.photos/300/300?random=6',
    type: 'ALBUM',
    releaseDate: '2022-10-21',
    trackCount: 13,
    totalDuration: 2700,
    description: 'Midnights is the tenth studio album by Taylor Swift.',
    tracks: [],
  },
];

// ─────────────────────────────────────────────
// MOCK FETCH
// ─────────────────────────────────────────────
function useAlbumList() {
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 400));
        setAlbums(MOCK_ALBUMS);
      } else {
        const res = await fetch('/api/media/albums', {
          headers: { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        setAlbums(Array.isArray(json) ? json : (json.data ?? []));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  return { albums, loading, error, refetch: load };
}

// ─────────────────────────────────────────────
// ALBUM CARD
// ─────────────────────────────────────────────
function AlbumCard({ album }) {
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const { playSong } = usePlayerStore();
  const [isFav, setIsFav] = useState(false);

  const handlePlayFirst = (e) => {
    e.stopPropagation();
    if (!album.tracks?.[0]) return;
    const track = album.tracks[0];
    if (track.isPremium && !user?.isPremium) {
      navigate('/plans');
      return;
    }
    playSong({ ...track, albumId: album.id });
  };

  const handleViewAlbum = () => {
    navigate(`/albums/${album.id}`);
  };

  const handleFav = (e) => {
    e.stopPropagation();
    setIsFav(!isFav);
  };

  const formatDate = (dateStr) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('vi-VN', { year: 'numeric', month: 'numeric', day: 'numeric' });
  };

  const formatDuration = (seconds) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hrs}h ${mins}m`;
  };

  return (
    <div className="alb-card" onClick={handleViewAlbum}>
      <div className="alb-card__cover-wrapper">
        <img src={album.cover} alt={album.title} className="alb-card__cover" />
        <div className="alb-card__overlay" />
      </div>

      <div className="alb-card__body">
        <div className="alb-card__meta">
          <span className={`alb-badge alb-badge--${album.type.toLowerCase()}`}>
            {album.type}
          </span>
          <span className="alb-card__release">
            {formatDate(album.releaseDate)}
          </span>
        </div>

        <h3 className="alb-card__title">{album.title}</h3>
        <p className="alb-card__artists">{album.artists.join(', ')}</p>

        <div className="alb-card__stats">
          <span>{album.trackCount} songs</span>
          <span>•</span>
          <span>{formatDuration(album.totalDuration || 0)}</span>
        </div>

        <div className="alb-card__actions">
          <button
            className="alb-btn alb-btn--pink"
            onClick={handlePlayFirst}
            title="Phát bài đầu tiên"
          >
            ▶ Phát
          </button>
          <button
            className="alb-btn alb-btn--outline"
            onClick={handleViewAlbum}
            title="Xem Album"
          >
            Xem Album
          </button>
          <button
            className="alb-btn alb-btn--icon"
            onClick={handleFav}
            title={isFav ? 'Bỏ yêu thích' : 'Yêu thích'}
          >
            <img src={isFav ? '/hearted.svg' : '/heart.svg'} alt="Favorite" />
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// SKELETON
// ─────────────────────────────────────────────
const SkeletonCard = () => (
  <div className="alb-skeleton">
    <div className="alb-skeleton__cover" />
    <div className="alb-skeleton__line alb-skeleton__line--wide" />
    <div className="alb-skeleton__line alb-skeleton__line--narrow" />
    <div className="alb-skeleton__line alb-skeleton__line--short" />
  </div>
);

// ─────────────────────────────────────────────
// ERROR STATE
// ─────────────────────────────────────────────
const ErrorBlock = ({ message, onRetry }) => (
  <div className="alb-state alb-state--error">
    <span className="alb-state__icon">⚠</span>
    <p className="alb-state__text">Lỗi tải dữ liệu: {message}</p>
    <button className="alb-btn alb-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

// ─────────────────────────────────────────────
// EMPTY STATE
// ─────────────────────────────────────────────
const EmptyBlock = () => (
  <div className="alb-state alb-state--empty">
    <span className="alb-state__icon">💿</span>
    <p className="alb-state__text">Không có album.</p>
  </div>
);

// ─────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────
export default function AlbumList() {
  const { albums, loading, error, refetch } = useAlbumList();

  if (loading) {
    return (
      <div className="alb-list-page">
        <div className="alb-section">
          <h1 className="alb-section__title">Albums</h1>
          <div className="alb-grid">
            {Array(6).fill(0).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="alb-list-page">
        <div className="alb-section">
          <h1 className="alb-section__title">Albums</h1>
          <ErrorBlock message={error} onRetry={refetch} />
        </div>
      </div>
    );
  }

  if (!albums?.length) {
    return (
      <div className="alb-list-page">
        <div className="alb-section">
          <h1 className="alb-section__title">Albums</h1>
          <EmptyBlock />
        </div>
      </div>
    );
  }

  return (
    <div className="alb-list-page">
      <div className="alb-section">
        <h1 className="alb-section__title">Albums</h1>
        <div className="alb-grid">
          {albums.map(album => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </div>
      </div>
    </div>
  );
}
