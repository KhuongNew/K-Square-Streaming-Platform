import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { resolveApiUrl } from '../services/apiClient';
import { normalizeMediaItem } from '../services/catalogApi';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  unfavoriteMedia
} from '../services/userLibraryApi';
import { formatDuration, labelFromEnum } from '../utils/formatters';
import '../assets/css/MediaCard.css';

const MediaCard = ({ media, onPlayOverride, queue = [] }) => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  if (!media) return null;

  // Đồng bộ hóa: Dùng song song dữ liệu cũ của bạn hoặc mapping từ object 'item' của backend
  const item = normalizeMediaItem(media);
  const normalizedQueue = (queue.length ? queue : [media]).map(normalizeMediaItem);
  const [isFav, setIsFav] = useState(item.isFavorite || false);
  const isCurrentMedia = currentSong?.id === item.id;

  const handlePlayClick = (e) => {
    e.stopPropagation();

    // Nếu parent truyền handler riêng và muốn can thiệp logic (ví dụ ở trang Home có Gate kiểm tra)
    if (onPlayOverride) {
      if (isCurrentMedia) {
        setPlaying(!isPlaying);
      } else {
        onPlayOverride(e, item);
      }
      return;
    }

    // Logic kiểm tra Premium mặc định bên trong Card (Hỗ trợ ADMIN có toàn quyền)
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    const isPremiumItem = item.isPremium || item.access_tier === 'PREMIUM';
    if (isPremiumItem && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }

    // Bật/Tắt trạng thái Play/Pause mượt mà dựa trên bài hát hiện tại
    if (isCurrentMedia) {
      setPlaying(!isPlaying);
    } else {
      playSong(item, normalizedQueue);
    }
  };

  const handleFavorite = async (e) => {
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !isFav;
    setIsFav(next);
    try {
      if (next) await favoriteMedia(item.id);
      else await unfavoriteMedia(item.id);
    } catch (error) {
      setIsFav(!next);
      alert(error.message || 'Không cập nhật được yêu thích');
    }
  };

  const handleAddToPlaylist = async (e) => {
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(item.id);
      alert(`Đã thêm "${item.title}" vào playlist.`);
    } catch (error) {
      alert(error.message || 'Không thêm được vào playlist');
    }
  };

  const handleViewDetails = () => {
    navigate(`/media/${item.id}`);
  };

  // Ưu tiên url từ API backend trả về qua hàm xử lý hình ảnh
  const coverImage = item.cover || item.image || resolveApiUrl(item.cover_url) || '/album.svg';

  // Xác định text hiển thị cho Access Tier (Premium / Free)
  const isPremiumTier = item.isPremium || item.access_tier === 'PREMIUM';

  return (
    <div
      className={`media-card-item ${isCurrentMedia && isPlaying ? 'active-playing' : ''}`}
      onClick={handleViewDetails}
    >
      <div className="media-card-image-wrapper">
        {coverImage ? (
          <img
            src={coverImage}
            alt={item.title || 'No title'}
            className="media-card-image"
            loading="lazy"
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = '/album.svg';
            }}
          />
        ) : (
          <div className="media-cover-fallback" aria-hidden="true">
            {item.title?.charAt(0)?.toUpperCase() || 'K'}
          </div>
        )}

        <div className="media-card-badges">
          {/* Badge kiểm tra gói tài khoản từ enum backend hoặc biến premium */}
          <span className={`media-card-badge card-badge media-card-badge--${isPremiumTier ? 'premium' : 'free'} card-badge--${isPremiumTier ? 'premium' : 'free'}`}>
            {item.access_tier ? labelFromEnum(item.access_tier) : (isPremiumTier ? 'Premium' : 'Free')}
          </span>
          <span className="badge-type">
            {item.media_type ? labelFromEnum(item.media_type) : (item.type?.toUpperCase() || 'AUDIO')}
          </span>
        </div>

        {/* Nút điều khiển nút Play hover xử lý chính xác icon Play/Pause tương ứng trạng thái hệ thống */}
        <button className="media-play-hover-btn play-hover-btn" onClick={handlePlayClick} title="Phát">
          <img
            src={isCurrentMedia && isPlaying ? '/Pause.svg' : '/Play.svg'}
            alt={isCurrentMedia && isPlaying ? 'Pause Control' : 'Play Control'}
            style={!(isCurrentMedia && isPlaying) ? { marginLeft: '2px' } : {}}
          />
        </button>
      </div>

      <div className="media-card-info">
        <h3 className="media-card-title" title={item.title || ''}>
          <Link to={`/media/${item.id}`} onClick={(e) => e.stopPropagation()}>
            {item.title || 'Unknown Title'}
          </Link>
        </h3>
        <p className="media-card-artist">{item.artist || 'Unknown Artist'}</p>
        <div className="media-card-meta-info">
          {item.duration_seconds ? (
            <span className="media-card-duration">{formatDuration(item.duration_seconds)}</span>
          ) : (
            item.duration && <span className="media-card-duration">{item.duration}</span>
          )}
        </div>
      </div>

      <div className="media-card-actions">
        <button className="action-icon-btn" onClick={handleFavorite} title={isFav ? 'Bỏ yêu thích' : 'Yêu thích'}>
          <img src={isFav ? '/hearted.svg' : '/heart.svg'} alt="Favorite" />
        </button>
        <button className="action-icon-btn" onClick={handleAddToPlaylist} title="Thêm vào Playlist">
          <img src="/AddtoPlaylist.svg" alt="Add to Playlist" />
        </button>
        <button className="btn-detail-link" onClick={(e) => { e.stopPropagation(); handleViewDetails(); }}>
          Chi tiết
        </button>
      </div>
    </div>
  );
};

export default MediaCard;
