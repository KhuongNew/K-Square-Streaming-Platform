import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import ArtistLinks from '../components/ArtistLinks';
import SongTable from '../components/SongTable';
import {
  getPublicAlbum,
  getPublicAlbumTracks,
  normalizeAlbum,
  normalizeMediaItem
} from '../services/catalogApi';
import {
  addMediaToDefaultPlaylist,
  favoriteAlbum,
  getFavoriteAlbumIds,
  getFavoriteIds,
  unfavoriteAlbum
} from '../services/userLibraryApi';
import '../assets/css/album.css';

const USE_MOCK = false;

const MOCK_ALBUMS = {
  1: {
    id: 1,
    title: 'Starboy',
    artists: ['The Weeknd'],
    cover: 'https://picsum.photos/300/300?random=1',
    type: 'ALBUM',
    releaseDate: '2016-11-25',
    trackCount: 18,
    totalDuration: 3600,
    description: 'Starboy is the third studio album by Canadian singer The Weeknd. It follows the massive success of Beauty Behind the Madness.',
    tracks: [
      { id: 101, discNumber: 1, trackNumber: 1, title: 'Starboy (feat. Daft Punk)', artist: 'The Weeknd, Daft Punk', duration: 230, isPremium: false, cover: 'https://picsum.photos/300/300?random=1' },
      { id: 102, discNumber: 1, trackNumber: 2, title: 'Party Monster', artist: 'The Weeknd', duration: 249, isPremium: true, cover: 'https://picsum.photos/300/300?random=1' },
      { id: 103, discNumber: 1, trackNumber: 3, title: 'False Alarm', artist: 'The Weeknd', duration: 220, isPremium: false, cover: 'https://picsum.photos/300/300?random=1' },
      { id: 104, discNumber: 1, trackNumber: 4, title: 'Reminder', artist: 'The Weeknd', duration: 218, isPremium: true, cover: 'https://picsum.photos/300/300?random=1' },
      { id: 105, discNumber: 1, trackNumber: 5, title: 'Rockin\'', artist: 'The Weeknd', duration: 232, isPremium: false, cover: 'https://picsum.photos/300/300?random=1' },
      { id: 106, discNumber: 1, trackNumber: 6, title: 'Secrets', artist: 'The Weeknd', duration: 265, isPremium: true, cover: 'https://picsum.photos/300/300?random=1' },
      { id: 107, discNumber: 1, trackNumber: 7, title: 'Prisoner', artist: 'The Weeknd', duration: 245, isPremium: false, cover: 'https://picsum.photos/300/300?random=1' },
      { id: 108, discNumber: 1, trackNumber: 8, title: 'Stargirl Interlude', artist: 'The Weeknd', duration: 190, isPremium: false, cover: 'https://picsum.photos/300/300?random=1' },
    ],
  },
  2: {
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
      { id: 201, discNumber: 1, trackNumber: 1, title: 'Alone Again', artist: 'The Weeknd', duration: 236, isPremium: false, cover: 'https://picsum.photos/300/300?random=2' },
      { id: 202, discNumber: 1, trackNumber: 2, title: 'Too Late', artist: 'The Weeknd', duration: 264, isPremium: true, cover: 'https://picsum.photos/300/300?random=2' },
      { id: 203, discNumber: 1, trackNumber: 3, title: 'Hardest To Love', artist: 'The Weeknd', duration: 215, isPremium: false, cover: 'https://picsum.photos/300/300?random=2' },
    ],
  },
  3: {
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
};

function useAlbumDetail(albumId) {
  const [album, setAlbum] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 400));
        const found = MOCK_ALBUMS[albumId];
        if (!found) throw new Error('Album not found');
        setAlbum(found);
      } else {
        const [albumData, trackData] = await Promise.all([
          getPublicAlbum(albumId),
          getPublicAlbumTracks(albumId).catch(() => [])
        ]);
        const normalizedAlbum = normalizeAlbum(albumData);
        normalizedAlbum.tracks = (Array.isArray(trackData) ? trackData : []).map((track, index) => ({
          ...normalizeMediaItem(track),
          trackNumber: track.trackNumber || track.track_number || index + 1
        }));
        setAlbum(normalizedAlbum);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [albumId]);

  useEffect(() => { load(); }, [load, albumId]);
  return { album, loading, error, refetch: load };
}

const SkeletonHeader = () => (
  <div className="ad-skeleton-header">
    <div className="ad-skeleton-cover" />
    <div className="ad-skeleton-text">
      <div className="ad-skeleton-line ad-skeleton-line--wide" />
      <div className="ad-skeleton-line ad-skeleton-line--narrow" />
      <div className="ad-skeleton-line ad-skeleton-line--short" />
    </div>
  </div>
);

const ErrorBlock = ({ message, onRetry }) => (
  <div className="ad-state ad-state--error">
    <img src="/info.svg" alt="" className="ad-state__icon-img" />
    <p className="ad-state__text">Lỗi tải dữ liệu: {message}</p>
    <button type="button" className="ad-btn ad-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

export default function AlbumDetail() {
  const { albumId } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore(s => s.user);
  const { playSong, currentSong, isPlaying, shuffle, toggleShuffle } = usePlayerStore();
  const { album, loading, error, refetch } = useAlbumDetail(albumId);
  const [isAlbumFav, setIsAlbumFav] = useState(false);
  const [albumFavCount, setAlbumFavCount] = useState(0);
  const [favoritedTrackIds, setFavoritedTrackIds] = useState([]);

  useEffect(() => {
    if (!user) {
      setFavoritedTrackIds([]);
      return;
    }
    getFavoriteIds()
      .then((ids) => setFavoritedTrackIds(ids.map(Number)))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    setAlbumFavCount(Number(album?.favoriteCount ?? album?.favorite_count ?? 0));
  }, [album?.id, album?.favoriteCount, album?.favorite_count]);

  useEffect(() => {
    if (!user || !albumId) {
      setIsAlbumFav(false);
      return undefined;
    }
    let cancelled = false;
    getFavoriteAlbumIds()
      .then((ids) => {
        if (!cancelled) {
          setIsAlbumFav(Array.isArray(ids) && ids.some((id) => String(id) === String(albumId)));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, albumId]);

  const handleToggleAlbumFavorite = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !isAlbumFav;
    setIsAlbumFav(next);
    setAlbumFavCount((c) => Math.max(0, c + (next ? 1 : -1)));
    try {
      const res = next ? await favoriteAlbum(album.id) : await unfavoriteAlbum(album.id);
      if (res && typeof res.favoriteCount === 'number') setAlbumFavCount(res.favoriteCount);
      notify(next ? 'Đã thêm album vào yêu thích' : 'Đã bỏ yêu thích album', 'success');
    } catch (err) {
      setIsAlbumFav(!next);
      setAlbumFavCount((c) => Math.max(0, c + (next ? -1 : 1)));
      notify(err?.message || 'Không cập nhật được yêu thích album', 'error');
    }
  };

  const handlePlayAll = (e) => {
    e.stopPropagation();
    if (!album?.tracks?.[0]) return;
    const track = album.tracks[0];
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (track.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    playSong({ ...track, albumId: album.id }, album.tracks.map((item) => ({ ...item, albumId: album.id })));
  };

  const handleShufflePlay = (e) => {
    e.stopPropagation();
    if (!album?.tracks?.length) return;
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    const playableTracks = album.tracks.filter((track) => !track.isPremium || hasPremiumAccess);
    if (!playableTracks.length) {
      navigate('/plans');
      return;
    }
    if (!shuffle) {
      toggleShuffle();
    }
    const randomTrack = playableTracks[Math.floor(Math.random() * playableTracks.length)];
    playSong(
      { ...randomTrack, albumId: album.id },
      album.tracks.map((item) => ({ ...item, albumId: album.id }))
    );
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
      notify(err.message || 'Không thêm được vào playlist', 'error');
    }
  };

  const handleViewDetail = (track) => {
    navigate(`/media/${track.id}`);
  };

  const formatDate = (dateStr) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('vi-VN', { year: 'numeric', month: 'long', day: 'numeric' });
  };

  const formatDuration = (seconds) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hrs}h ${mins}m`;
  };

  if (loading) {
    return (
      <div className="ad-detail-page">
        <SkeletonHeader />
        <div className="ad-track-list-section">
          <SongTable isLoading={true} tableClassName="st" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="ad-detail-page">
        <ErrorBlock message={error} onRetry={refetch} />
      </div>
    );
  }

  if (!album) {
    return (
      <div className="ad-detail-page">
        <div className="ad-state ad-state--empty">
          <img src="/album.svg" alt="" className="ad-state__icon-img" />
          <p className="ad-state__text">Album không tìm thấy.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="ad-detail-page">
      <div className="ad-header" style={{
        backgroundImage: `url('${album.cover}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}>
        <div className="ad-header__overlay" />
        <div className="ad-header__content">
          <img
            src={album.cover}
            alt={album.title}
            className="ad-header__cover"
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = '/album.svg';
            }}
          />

          <div className="ad-header__meta">
            <span className={`ad-badge ad-badge--${album.type.toLowerCase()}`}>
              {album.type}
            </span>
            <h1 className="ad-header__title">{album.title}</h1>
            <p className="ad-header__artists">
              <ArtistLinks artists={album.artistLinks} fallback={album.artists.join(' • ')} separator=" • " />
            </p>
            <p className="ad-header__description">{album.description}</p>

            <div className="ad-header__stats">
              <span className="ad-header__stat-item">{album.trackCount} bài hát</span>
              <span className="ad-header__stat-sep">•</span>
              <span className="ad-header__stat-item">{formatDuration(album.totalDuration)}</span>
              <span className="ad-header__stat-sep">•</span>
              <span className="ad-header__stat-item">{formatDate(album.releaseDate)}</span>
              <span className="ad-header__stat-sep">•</span>
              <span className="ad-header__stat-item">♥ {albumFavCount.toLocaleString('vi-VN')} lượt thích</span>
            </div>

            <div className="ad-header__actions">
              <button
                type="button"
                className="ad-btn ad-btn--pink ad-btn--large"
                onClick={handlePlayAll}
              >
                <img src="/Play.svg" alt="" className="btn-inline-icon" />
                Phát tất cả
              </button>
              <button
                type="button"
                className="ad-btn ad-btn--outline ad-btn--large"
                onClick={handleShufflePlay}
              >
                <img src="/Shuffle.svg" alt="" className="btn-inline-icon" />
                Trộn bài
              </button>
              <button
                type="button"
                className="ad-btn ad-btn--outline ad-btn--large"
                onClick={handleToggleAlbumFavorite}
                title={isAlbumFav ? 'Bỏ yêu thích album' : 'Yêu thích album'}
                aria-label={isAlbumFav ? 'Bỏ yêu thích album' : 'Yêu thích album'}
              >
                <img src={isAlbumFav ? '/hearted.svg' : '/heart.svg'} alt="" className="btn-inline-icon" />
                {albumFavCount.toLocaleString('vi-VN')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {album.tracks && album.tracks.length > 0 && (
        <div className="ad-track-list-section">
          <div className="ad-track-list-header">
            <span className="ad-track-list-title">Danh sách bài hát</span>
          </div>

          <SongTable
            songs={album.tracks.map((item) => ({ ...item, albumId: album.id }))}
            currentTrackId={currentSong?.id}
            isPlaying={isPlaying}
            initialFavoritedIds={favoritedTrackIds}
            onAddPlaylist={handleAddToPlaylist}
            onViewDetail={handleViewDetail}
            tableClassName="st"
            showArtistColumn={true}
          />
        </div>
      )}
    </div>
  );
}
