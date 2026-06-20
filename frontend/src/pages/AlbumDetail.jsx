import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import SongTable from '../components/SongTable';
import {
  getPublicAlbum,
  getPublicAlbumTracks,
  normalizeAlbum,
  normalizeMediaItem
} from '../services/catalogApi';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  unfavoriteMedia
} from '../services/userLibraryApi';
import '../assets/css/album.css';

// ─────────────────────────────────────────────
// ⚙️  ĐẶT true → dùng mock, false → gọi API thật
// ─────────────────────────────────────────────
const USE_MOCK = false;

// ─────────────────────────────────────────────
// MOCK DATA (từ AlbumList)
// ─────────────────────────────────────────────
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

// ─────────────────────────────────────────────
// MOCK FETCH
// ─────────────────────────────────────────────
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
        const album = normalizeAlbum(albumData);

        // Fetch tracks nếu chưa có
        album.tracks = (Array.isArray(trackData) ? trackData : []).map((track, index) => ({
          ...normalizeMediaItem(track),
          trackNumber: track.trackNumber || track.track_number || index + 1
        }));
        setAlbum(album);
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

// ─────────────────────────────────────────────
// SKELETON
// ─────────────────────────────────────────────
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

// ─────────────────────────────────────────────
// ERROR & EMPTY
// ─────────────────────────────────────────────
const ErrorBlock = ({ message, onRetry }) => (
  <div className="ad-state ad-state--error">
    <span className="ad-state__icon">⚠</span>
    <p className="ad-state__text">Lỗi tải dữ liệu: {message}</p>
    <button className="ad-btn ad-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

// ─────────────────────────────────────────────
// TRACK ROW
// ─────────────────────────────────────────────
function TrackRow({ track, album, index }) {
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();
  const [isFav, setIsFav] = useState(false);

  const isCurrentTrack = currentSong?.id === track.id;

  const handlePlayClick = (e) => {
    e.stopPropagation();
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (track.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    if (isCurrentTrack) {
      setPlaying(!isPlaying);
    } else {
      playSong({ ...track, albumId: album.id }, album.tracks.map((item) => ({ ...item, albumId: album.id })));
    }
  };

  const handleFav = async (e) => {
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !isFav;
    setIsFav(next);
    try {
      if (next) await favoriteMedia(track.id);
      else await unfavoriteMedia(track.id);
    } catch (error) {
      setIsFav(!next);
      alert(error.message || 'Không cập nhật được yêu thích');
    }
  };

  const handleAddPlaylist = async (e) => {
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(track.id);
      alert(`Đã thêm "${track.title}" vào playlist.`);
    } catch (error) {
      alert(error.message || 'Không thêm được vào playlist');
    }
  };

  const handleViewArtist = (e) => {
    e.stopPropagation();
    const artistId = track.artists?.[0]?.id || track.artist_id || track.artistId;
    if (artistId) navigate(`/artists/${artistId}`);
    else navigate(`/search?q=${encodeURIComponent(track.artist || '')}`);
  };

  const formatDuration = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <tr className={`ad-track-row ${isCurrentTrack ? 'ad-track-row--playing' : ''}`}>
      <td className="ad-track-num">
        <span>{track.trackNumber || index + 1}</span>
      </td>
      <td className="ad-track-title-cell">
        <button
          className="ad-play-mini-btn"
          onClick={handlePlayClick}
          title="Phát"
        >
          <img
            src={isCurrentTrack && isPlaying ? '/Pause.svg' : '/Play.svg'}
            alt="Play"
          />
        </button>
        <div className="ad-track-info">
          <span className="ad-track-title">{track.title}</span>
          <span className="ad-track-artist">{track.artist}</span>
        </div>
      </td>
      <td className="ad-track-duration">{formatDuration(track.duration)}</td>
      <td className="ad-track-access">
        <span className={`ad-badge ad-badge--${track.isPremium ? 'premium' : 'free'}`}>
          {track.isPremium ? 'Premium' : 'Free'}
        </span>
      </td>
      <td className="ad-track-actions">
        <button
          className="ad-icon-btn"
          onClick={handleFav}
          title={isFav ? 'Bỏ yêu thích' : 'Yêu thích'}
        >
          <img src={isFav ? '/hearted.svg' : '/heart.svg'} alt="Fav" />
        </button>
        <button
          className="ad-icon-btn"
          onClick={handleAddPlaylist}
          title="Thêm vào Playlist"
        >
          <img src="/AddtoPlaylist.svg" alt="Playlist" />
        </button>
        <button
          className="ad-icon-btn"
          onClick={handleViewArtist}
          title="Xem nghệ sĩ"
        >
          <img src="/arrow-right.svg" alt="View" style={{ width: '14px' }} />
        </button>
      </td>
    </tr>
  );
}

// ─────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────
export default function AlbumDetail() {
  const { albumId } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const { playSong, currentSong, isPlaying } = usePlayerStore();
  const { album, loading, error, refetch } = useAlbumDetail(albumId);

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

  const handleAddToPlaylist = (track) => {
    alert(`Thêm "${track.title}" vào danh sách phát`);
  };

  const handleViewArtist = (track) => {
    navigate(`/artists/${encodeURIComponent(track.artist)}`);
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
          <span className="ad-state__icon">💿</span>
          <p className="ad-state__text">Album không tìm thấy.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="ad-detail-page">
      {/* ── HEADER ── */}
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
            <p className="ad-header__artists">{album.artists.join(' • ')}</p>
            <p className="ad-header__description">{album.description}</p>

            <div className="ad-header__stats">
              <span className="ad-header__stat-item">{album.trackCount} songs</span>
              <span className="ad-header__stat-sep">•</span>
              <span className="ad-header__stat-item">{formatDuration(album.totalDuration)}</span>
              <span className="ad-header__stat-sep">•</span>
              <span className="ad-header__stat-item">{formatDate(album.releaseDate)}</span>
            </div>

            <div className="ad-header__actions">
              <button
                className="ad-btn ad-btn--pink ad-btn--large"
                onClick={handlePlayAll}
              >
                ▶ Phát tất cả
              </button>
              <button
                className="ad-btn ad-btn--outline ad-btn--large"
              >
                ⚙ Shuffle
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── TRACK LIST ── */}
      {album.tracks && album.tracks.length > 0 && (
        <div className="ad-track-list-section">
          <div className="ad-track-list-header">
            <span className="ad-track-list-title">Danh sách bài hát</span>
          </div>

          <SongTable
            songs={album.tracks}
            currentTrackId={currentSong?.id}
            isPlaying={isPlaying}
            onAddPlaylist={handleAddToPlaylist}
            onViewDetail={handleViewArtist}
            tableClassName="st"
            showArtistColumn={true}
          />
        </div>
      )}
    </div>
  );
}
