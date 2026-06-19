import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import { resolveApiUrl } from '../services/apiClient';
import {
  getMedia,
  getMediaLyrics,
  getMediaTimedLyrics,
  getMediaSubtitles
} from '../services/mediaApi';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  unfavoriteMedia
} from '../services/userLibraryApi';
import {
  formatDate,
  formatDuration,
  formatFileSize,
  labelFromEnum
} from '../utils/formatters';
import '../assets/css/MediaDetail.css';

// ========================================================
// ⚙️ CẤU HÌNH: ĐẶT true ĐỂ DÙNG MOCK DATA (FRONTEND TEST)
// ========================================================
const USE_MOCK = true;

// --- DỮ LIỆU MOCK ---
const MOCK_MEDIA_DETAIL = {
  id: 1,
  title: 'Whatever It Takes',
  description: 'Một bản hit mang đậm phong cách Pop Rock mạnh mẽ, truyền cảm hứng vượt qua giới hạn bản thân.',
  type: 'audio',
  genre: 'Pop Rock',
  isPremium: true,
  duration: '3:39',
  releaseDate: '2017-05-08',
  artists: [{ id: 'a1', name: 'Imagine Dragons' }],
  album: { id: 'al1', title: 'Evolve' },
  trackNumber: 3,
  artist: 'Imagine Dragons',
  cover: 'https://picsum.photos/400/400?random=1',
  image: 'https://picsum.photos/400/400?random=1',
  src: null,
};

const MediaDetail = () => {
  const { id: mediaId } = useParams();
  const navigate = useNavigate();

  // ── Stores ──────────────────────────────────────────────
  const { user } = useAuthStore();
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  // ── States ──────────────────────────────────────────────
  const [media, setMedia]         = useState(null);
  const [lyricsMeta, setLyricsMeta] = useState(null);
  const [subMeta, setSubMeta]     = useState(null);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState(null);
  const [isFavorite, setIsFavorite] = useState(false);

  // ── Fetch dữ liệu ────────────────────────────────────────
  const fetchMediaData = async () => {
    setLoading(true);
    setError(null);

    if (USE_MOCK) {
      setTimeout(() => {
        if (mediaId === '404') {
          setError({ status: 404, message: 'Media không tồn tại' });
        } else {
          setMedia({ ...MOCK_MEDIA_DETAIL, id: Number(mediaId) || MOCK_MEDIA_DETAIL.id });
          setLyricsMeta({ available: true, format: 'lrc' });
          setSubMeta({ available: false });
        }
        setLoading(false);
      }, 500);
      return;
    }

    // ── Real API ──────────────────────────────────────────
    try {
      const headers = { Authorization: `Bearer ${localStorage.getItem('token') || ''}` };
      const resMedia = await fetch(`/api/media/${mediaId}`, { headers });

      if (!resMedia.ok) {
        const err = new Error();
        err.status = resMedia.status;
        throw err;
      }

      // Lấy thông tin Lyrics đi kèm nếu có
      try {
        const lyricsData = await getMediaTimedLyrics(mediaId).catch(() => getMediaLyrics(mediaId));
        if (lyricsData) setLyricsMeta(lyricsData);
      } catch (e) {
        console.log("Chưa có hoặc không tải được lyrics");
      }

      fetch(`/api/media/${mediaId}/lyrics`, { headers })
        .then(r => r.ok ? r.json() : null)
        .then(json => { if (json) setLyricsMeta(json); })
        .catch(() => {});

      fetch(`/api/media/${mediaId}/subtitles`, { headers })
        .then(r => r.ok ? r.json() : null)
        .then(json => { if (json) setSubMeta(json); })
        .catch(() => {});

    } catch (err) {
      const status = err.status || 500;
      if (status === 401) { navigate('/login'); return; }
      if (status === 403) { navigate('/plans'); return; }
      setError({ status, message: status === 404 ? 'Bài hát không tồn tại.' : 'Không thể kết nối đến máy chủ.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMediaData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId]);

  const isThisTrackLoaded = currentSong !== null && Number(currentSong.id) === Number(media?.id);
  const isThisTrackPlaying = isThisTrackLoaded && isPlaying;

  // ── Xử lý phát nhạc ─────────────────────────────────────
  const handlePlayback = async () => {
    if (!media) return;

    if (isThisTrackLoaded) {
      setPlaying(!isPlaying);
      return;
    }

    if (media.isPremium) {
      if (!user) {
        navigate('/login', { state: { message: 'Vui lòng đăng nhập để nghe nhạc Premium' } });
        return;
      }
      const hasPremiumAccess = user.isPremium || user.role === 'ADMIN';
      if (!hasPremiumAccess) {
        navigate('/plans', { state: { message: 'Nâng cấp Premium để nghe bài hát này' } });
        return;
      }
    }

    let playbackSrc = media.src;

    if (!USE_MOCK) {
      try {
        const res = await fetch(`/api/media/${mediaId}/playback`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
        });

        if (res.status === 401) { navigate('/login'); return; }
        if (res.status === 403) { navigate('/plans'); return; }
        if (res.status === 404) { setError({ status: 404, message: 'File không tồn tại.' }); return; }
        if (res.status === 416) {
          console.warn('[MediaDetail] 416 Range Not Satisfiable, player will fallback.');
        } else if (!res.ok) {
          setError({ status: res.status, message: 'Lỗi máy chủ, vui lòng thử lại.' });
          return;
        }

        const json = await res.json();
        playbackSrc = json.url || json.src || json.streamUrl || null;
      } catch {
        setError({ status: 500, message: 'Không thể kết nối đến máy chủ.' });
        return;
      }
    }

    const songForPlayer = {
      id: media.id,
      title: media.title,
      artist: media.artist || media.artist_names || (media.artists?.map(a => a.name).join(', ')) || 'Unknown Artist',
      image: resolveApiUrl(media.cover_url) || '/default-cover.svg',
      cover: resolveApiUrl(media.cover_url) || '/default-cover.svg',
      src: resolveApiUrl(media.stream_url || `/api/media/${mediaId}/stream`),
      isPremium: isPremiumItem,
    };

    playSong(songForPlayer);
  };

  const toggleFavorite = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !isFavorite;
    setIsFavorite(next);
    try {
      if (next) await favoriteMedia(media.id);
      else await unfavoriteMedia(media.id);
    } catch (error) {
      setIsFavorite(!next);
      alert(error.message || 'Không cập nhật được yêu thích');
    }
  };

  const handleAddPlaylist = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(media.id);
      alert(`Đã thêm "${media.title}" vào playlist.`);
    } catch (error) {
      alert(error.message || 'Không thêm được vào playlist');
    }
  };

  // ── Loading ──────────────────────────────────────────────
  if (loading) {
    return (
      <div className="media-detail-page">
        <div className="skeleton-pulse skeleton-loading-box" />
      </div>
    );
  }

  // ── Error ────────────────────────────────────────────────
  if (error) {
    return (
      <div className="media-detail-page">
        <div className="error-container">
          <h2 className="error-code">{error.status || 'Lỗi'}</h2>
          <p className="error-msg">{error.message}</p>
          <button className="btn btn-primary btn-retry" onClick={fetchMediaData}>
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  if (!media) return null;

  return (
    <div className="media-detail-page">
      {/* ── SECTION 1: HEADER ──────────────────────────────── */}
      <section className="media-detail-container">
        {/* Cover */}
        <div className="media-cover-wrapper">
          <img src={media.cover} alt={media.title} className="media-cover-img" />
        </div>

        {/* Meta */}
        <div className="media-meta-info">
          {/* Badges */}
          <div className="media-badges">
            <span className={`badge-status ${media.isPremium ? 'premium' : 'free'}`}>
              {media.isPremium ? 'Premium' : 'Free'}
            </span>
            <span className="media-type-genre">
              {media.type} • {media.genre}
            </span>
          </div>

          <h1 className="media-title">{media.title}</h1>
          <p className="media-desc">{media.description}</p>

          {/* Action Buttons */}
          <div className="media-actions">
            <button onClick={handlePlayback} className="btn-play">
              {isThisTrackPlaying ? '⏸ Tạm dừng' : '▶ Phát nhạc'}
            </button>

            <button onClick={toggleFavorite} title={isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'} className="btn-fav">
              <img src={isFavorite ? '/hearted.svg' : '/heart.svg'} alt="Yêu thích" />
            </button>

            <button onClick={handleAddPlaylist} className="btn-outline-rounded">
              + Thêm Playlist
            </button>

            {media.isPremium && (!user || (!user.isPremium && user.role !== 'ADMIN')) && (
              <button onClick={() => navigate('/plans')} className="btn-premium-link">
                Xem gói Premium
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ── SECTION 2: DETAIL + LYRICS ──────────────────────── */}
      <div className="media-content-layout">
        {/* Cột trái */}
        <div className="media-sidebar">
          {/* Thông tin chi tiết */}
          <div className="sidebar-card">
            <h3>Thông tin <span className="text-pink">Chi tiết</span></h3>
            <ul className="info-list">
              <li><strong>Thời lượng:</strong> {media.duration}</li>
              <li><strong>Phát hành:</strong> {media.releaseDate}</li>
              {media.trackNumber && (
                <li><strong>Track:</strong> {media.trackNumber}</li>
              )}
              <li><strong>Thể loại:</strong> {media.genre}</li>
            </ul>
          </div>

          {/* Liên kết nổi bật */}
          <div className="sidebar-card">
            <h3>Liên kết <span className="text-pink">Nổi bật</span></h3>
            <div className="link-list">
              {media.artists?.map(artist => (
                <Link key={artist.id} to={`/artists/${artist.id}`} className="highlight-link">
                  👤 Xem Artist: {artist.name}
                </Link>
              ))}
              {media.album && (
                <Link to={`/albums/${media.album.id}`} className="highlight-link">
                  💿 Xem Album: {media.album.title}
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Cột phải — Lyrics */}
        <div className="lyrics-container">
          <h3>Lời bài hát <span className="text-pink">& Sub</span></h3>
          <div className="lyrics-box">
            <span className="lyrics-icon">🎵</span>
            <p className="lyrics-status">
              {lyricsMeta?.available ? 'Lyrics chưa khả dụng trong trình phát.' : 'Bài hát này hiện chưa có lời.'}
            </p>
            {subMeta?.available && (
              <p className="sub-status">* Có hỗ trợ phụ đề kèm theo</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MediaDetail;
