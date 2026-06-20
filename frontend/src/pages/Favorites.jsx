import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import SongTable from '../components/SongTable';
import { normalizeMediaItem } from '../services/catalogApi';
import { addMediaToDefaultPlaylist, listFavorites, unfavoriteMedia } from '../services/userLibraryApi';
import '../assets/css/favorites.css';
import '../assets/css/song-table.css';

// ─────────────────────────────────────────────
// ⚙️ ĐẶT true → dùng mock, false → gọi API thật
// ─────────────────────────────────────────────
const USE_MOCK = false;

// ─────────────────────────────────────────────
// MOCK DATA
// ─────────────────────────────────────────────
const MOCK_FAVORITES = [
  {
    id: 1,
    title: 'Starboy (feat. Daft Punk)',
    artist: 'The Weeknd',
    cover: 'https://picsum.photos/100/100?random=101',
    isPremium: false,
    duration: 230,
    addedAt: '2024-12-15T10:30:00Z'
  },
  {
    id: 2,
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    cover: 'https://picsum.photos/100/100?random=102',
    isPremium: false,
    duration: 200,
    addedAt: '2024-12-14T14:20:00Z'
  },
  {
    id: 3,
    title: 'Anti-Hero',
    artist: 'Taylor Swift',
    cover: 'https://picsum.photos/100/100?random=103',
    isPremium: false,
    duration: 201,
    addedAt: '2024-12-13T09:15:00Z'
  },
  {
    id: 4,
    title: 'Midnight Rain',
    artist: 'Taylor Swift',
    cover: 'https://picsum.photos/100/100?random=104',
    isPremium: true,
    duration: 180,
    addedAt: '2024-12-12T16:45:00Z'
  },
  {
    id: 5,
    title: 'Thriller',
    artist: 'Michael Jackson',
    cover: 'https://picsum.photos/100/100?random=105',
    isPremium: false,
    duration: 358,
    addedAt: '2024-12-11T11:20:00Z'
  },
  {
    id: 6,
    title: 'Shape of You',
    artist: 'Ed Sheeran',
    cover: 'https://picsum.photos/100/100?random=106',
    isPremium: true,
    duration: 235,
    addedAt: '2024-12-10T13:30:00Z'
  },
  {
    id: 7,
    title: 'Uptown Funk',
    artist: 'Mark Ronson ft. Bruno Mars',
    cover: 'https://picsum.photos/100/100?random=107',
    isPremium: false,
    duration: 269,
    addedAt: '2024-12-09T10:00:00Z'
  },
  {
    id: 8,
    title: 'Levitating',
    artist: 'Dua Lipa',
    cover: 'https://picsum.photos/100/100?random=108',
    isPremium: false,
    duration: 203,
    addedAt: '2024-12-08T15:25:00Z'
  }
];

// ─────────────────────────────────────────────
// HOOKS
// ─────────────────────────────────────────────
function useFavoritesMedia() {
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 400));
        setFavorites(MOCK_FAVORITES);
      } else {
        const result = await listFavorites({ limit: 100, offset: 0 });
        setFavorites((result.items || []).map((item) => ({
          ...normalizeMediaItem(item),
          cover: normalizeMediaItem(item).image,
          addedAt: item.added_at || item.addedAt
        })));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  return { favorites, loading, error, refetch: load };
}

// ─────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────
export default function Favorites() {
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const { currentSong, isPlaying } = usePlayerStore();

  const { favorites, loading, error, refetch } = useFavoritesMedia();
  const [removed, setRemoved] = useState(new Set());

  if (!user) {
    return (
      <div className="fav-page">
        <div className="fav-container">
          <div className="fav-auth-required">
            <span className="fav-auth-required__icon">🔒</span>
            <h2>Vui lòng đăng nhập</h2>
            <p>Để xem danh sách yêu thích của bạn</p>
            <button 
              className="fav-btn fav-btn--pink"
              onClick={() => navigate('/login')}
            >
              Đăng nhập
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleRemoveFavorite = async (mediaId) => {
    setRemoved(prev => new Set([...prev, mediaId]));
    try {
      await unfavoriteMedia(mediaId);
    } catch {
      setRemoved(prev => {
        const next = new Set(prev);
        next.delete(mediaId);
        return next;
      });
    }
  };

  const handleAddToPlaylist = async (media) => {
    await addMediaToDefaultPlaylist(media.id).catch(() => {});
  };

  const handleViewDetail = (media) => {
    navigate(`/media/${media.id}`);
  };

  const displayedFavorites = favorites.filter(f => !removed.has(f.id));

  return (
    <div className="fav-page">
      <div className="fav-container">
        <div className="fav-header">
          <h1 className="fav-page-title">Yêu Thích</h1>
          <p className="fav-page-subtitle">
            {displayedFavorites.length} bài hát
          </p>
        </div>

        {loading && (
          <SongTable 
            isLoading={true} 
            tableClassName="st"
            skeletonRows={6}
          />
        )}

        {error && !loading && (
          <div className="fav-state fav-state--error">
            <span className="fav-state__icon">⚠</span>
            <p className="fav-state__text">Lỗi tải dữ liệu: {error}</p>
            <button className="fav-btn fav-btn--pink" onClick={refetch}>Thử lại</button>
          </div>
        )}

        {!loading && !error && displayedFavorites.length === 0 && (
          <SongTable 
            songs={[]} 
            isEmpty={true}
            emptyMessage="Bạn chưa yêu thích nội dung nào."
            tableClassName="st"
          />
        )}

        {!loading && !error && displayedFavorites.length > 0 && (
          <SongTable
            songs={displayedFavorites}
            currentTrackId={currentSong?.id}
            isPlaying={isPlaying}
            onRemove={handleRemoveFavorite}
            onAddPlaylist={handleAddToPlaylist}
            onViewDetail={handleViewDetail}
            tableClassName="st"
            showArtistColumn={true}
            showRemoveBtn={true}
          />
        )}
      </div>
    </div>
  );
}
