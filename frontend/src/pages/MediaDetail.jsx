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

const MediaDetail = () => {
  const { id: mediaId } = useParams();
  const navigate = useNavigate();

  // ── Stores ──────────────────────────────────────────────
  const { user } = useAuthStore();
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  // ── States ──────────────────────────────────────────────
  const [media, setMedia] = useState(null);
  const [lyricsMeta, setLyricsMeta] = useState(null);
  const [subMeta, setSubMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isFavorite, setIsFavorite] = useState(false);

  // ── Fetch dữ liệu thật từ API ───────────────────────────
  const fetchMediaData = async () => {
    setLoading(true);
    setError(null);

    try {
      // Gọi API lấy thông tin chi tiết bài hát bằng hàm của hệ thống
      const mediaData = await getMedia(mediaId);
      if (mediaData) {
        mediaData.id = Number(mediaData.id);
        setMedia(mediaData);
      }

      // Lấy thông tin Lyrics đi kèm nếu có
      try {
        const lyricsData = await getMediaTimedLyrics(mediaId).catch(() => getMediaLyrics(mediaId));
        if (lyricsData) setLyricsMeta(lyricsData);
      } catch (e) {
        console.log("Chưa có hoặc không tải được lyrics");
      }

      // Lấy thông tin phụ đề (Subtitles) đi kèm nếu có
      try {
        const subData = await getMediaSubtitles(mediaId);
        if (subData) setSubMeta(subData);
      } catch (e) {
        console.log("Chưa có hoặc không tải được phụ đề");
      }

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

  // ── Xử lý phát nhạc mượt mà ─────────────────────────────
  const handlePlayback = async () => {
    if (!media) return;

    if (isThisTrackLoaded) {
      setPlaying(!isPlaying);
      return;
    }

    const isPremiumItem = media.isPremium || media.access_tier === 'PREMIUM';

    if (isPremiumItem) {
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

    // Mapping chính xác dữ liệu cấu trúc object từ API backend sang cho Player Store nhận dạng diện rộng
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

  // ── Trạng thái Loading Components chuẩn ─────────────────
  if (loading) return <LoadingState message="Đang tải thông tin bài hát..." />;

  // ── Trạng thái Error Components chuẩn ───────────────────
  if (error) {
    return (
      <ErrorState 
        title={String(error.status || 'Lỗi')} 
        message={error.message} 
        onRetry={fetchMediaData} 
      />
    );
  }

  if (!media) return null;

  return (
    <div className="media-detail-page">
      <Link className="back-link" to="/media" style={{ textDecoration: 'none', color: '#aaa', display: 'inline-block', marginBottom: '16px' }}>
        ← Quay lại danh sách
      </Link>

      {/* ── SECTION 1: HEADER INFO ────────────────────────── */}
      <section className="media-detail-container">
        {/* Cover Image Wrapper */}
        <div className="media-cover-wrapper">
          {media.cover_url ? (
            <img src={resolveApiUrl(media.cover_url)} alt={media.title} className="media-cover-img" />
          ) : (
            <div className="media-cover-img media-cover-fallback" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#282828', height: '100%', fontSize: '48px', fontWeight: 'bold' }}>
              {media.title?.charAt(0)?.toUpperCase() || 'K'}
            </div>
          )}
        </div>

        {/* Meta Info */}
        <div className="media-meta-info">
          <div className="media-badges">
            <span className={`badge-status ${(media.isPremium || media.access_tier === 'PREMIUM') ? 'premium' : 'free'}`}>
              {media.access_tier ? labelFromEnum(media.access_tier) : ((media.isPremium || media.access_tier === 'PREMIUM') ? 'Premium' : 'Free')}
            </span>
            <span className="media-type-genre">
              {media.media_type ? labelFromEnum(media.media_type) : (media.type || 'AUDIO')} • {media.genre || 'General'}
            </span>
          </div>

          <h1 className="media-title">{media.title}</h1>
          <p className="media-desc">{media.description || 'Không có mô tả cho bài viết này.'}</p>

          {/* Action Control Row */}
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

            {(media.isPremium || media.access_tier === 'PREMIUM') && (!user || (!user.isPremium && user.role !== 'ADMIN')) && (
              <button onClick={() => navigate('/plans')} className="btn-premium-link">
                Xem gói Premium
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ── SECTION 2: DETAIL METADATA + LYRICS LAYOUT ────── */}
      <div className="media-content-layout">
        {/* Cột trái: Chi tiết metadata */}
        <div className="media-sidebar">
          <div className="sidebar-card">
            <h3>Thông tin <span className="text-pink">Chi tiết</span></h3>
            <ul className="info-list">
              <li>
                <strong>Thời lượng:</strong> {media.duration_seconds ? formatDuration(media.duration_seconds) : (media.duration || '—')}
              </li>
              <li>
                <strong>Phát hành:</strong> {media.release_date ? formatDate(media.release_date) : (media.releaseDate || 'Chưa rõ')}
              </li>
              {media.track_number && (
                <li><strong>Số thứ tự Track:</strong> {media.track_number}</li>
              )}
              <li><strong>Trạng thái:</strong> {media.status ? labelFromEnum(media.status) : 'Khả dụng'}</li>
            </ul>
          </div>

          {/* Nghệ sĩ & Album điều hướng */}
          <div className="sidebar-card">
            <h3>Liên kết <span className="text-pink">Nổi bật</span></h3>
            <div className="link-list">
              {media.artists && media.artists.length > 0 ? (
                media.artists.map(artist => (
                  <Link 
                    key={artist.id} 
                    to={`/artists/${artist.id}`} 
                    className="btn-secondary" 
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', borderRadius: '4px', textDecoration: 'none', padding: '10px', marginBottom: '8px' }}
                  >
                    <img src="/artist.svg" alt="Artist" style={{ width: '16px', height: '16px', filter: 'brightness(0) saturate(1) invert(1)' }} />
                    Xem Artist: {artist.name}
                  </Link>
                ))
              ) : (
                (media.artist || media.artist_names) && (
                  <div className="btn-secondary" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '10px', borderRadius: '4px', color: '#fff' }}>
                    Art: {media.artist || media.artist_names}
                  </div>
                )
              )}

              {media.album_id && media.album_title && (
                <Link 
                  to={`/albums/${media.album_id}`} 
                  className="btn-secondary" 
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', borderRadius: '4px', textDecoration: 'none', padding: '10px' }}
                >
                  <img src="/album.svg" alt="Album" style={{ width: '16px', height: '16px', filter: 'brightness(0) saturate(1) invert(1)' }} />
                  Xem Album: {media.album_title}
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Cột phải: Khối hiển thị Lyrics & Phụ đề */}
        <div className="lyrics-container">
          <h3>Lời bài hát <span className="text-pink">& Phụ đề</span></h3>
          <div className="lyrics-box">
            <img src="/lyric.svg" alt="Lyrics" style={{ width: '48px', height: '48px', marginBottom: '16px', filter: 'brightness(0) saturate(1) invert(1)' }} />
            <p className="lyrics-status">
              {lyricsMeta || media.lyrics ? 'Lời bài hát đã được tích hợp và đồng bộ tự động trong trình phát hệ thống.' : 'Bài hát này hiện chưa được cập nhật lời.'}
            </p>
            {(subMeta || media.has_subtitles) && (
              <p className="sub-status" style={{ color: '#ff4d8d', marginTop: '8px', fontSize: '13px' }}>
                * Hệ thống có hỗ trợ tệp phụ đề kèm theo
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MediaDetail;
