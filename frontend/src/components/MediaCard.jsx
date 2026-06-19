import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import '../assets/css/MediaCard.css';

const MediaCard = ({ media, onPlayOverride }) => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  if (!media) return null;

  const [isFav, setIsFav] = useState(media.isFavorite || false);
  const isCurrentMedia = currentSong?.id === media.id;

  const handlePlayClick = (e) => {
    e.stopPropagation();

    // Nếu parent truyền handler riêng và muốn can thiệp logic (ví dụ ở trang Home có Gate kiểm tra)
    if (onPlayOverride) {
      // Nhằm tối ưu cơ chế bật tắt đồng bộ, ta bổ sung kiểm tra trạng thái đang trùng bài tại đây
      if (isCurrentMedia) {
        setPlaying(!isPlaying);
      } else {
        onPlayOverride(e, media);
      }
      return;
    }

    // Logic kiểm tra Premium mặc định bên trong Card (Hỗ trợ ADMIN có toàn quyền)
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (media.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }

    // Bật/Tắt trạng thái Play/Pause mượt mà dựa trên bài hát hiện tại
    if (isCurrentMedia) {
      setPlaying(!isPlaying);
    } else {
      playSong(media);
    }
  };

  const handleFavorite = (e) => {
    e.stopPropagation();
    setIsFav(!isFav);
  };

  const handleAddToPlaylist = (e) => {
    e.stopPropagation();
    alert(`Thêm "${media.title}" vào danh sách phát thành công!`);
  };

  const handleViewDetails = () => {
    navigate(`/media/${media.id}`);
  };

  const coverImage = media.image || `https://picsum.photos/300/300?random=${media.id}`;

  return (
    <div
      className={`media-card-item ${isCurrentMedia && isPlaying ? 'active-playing' : ''}`}
      onClick={handleViewDetails}
    >
      <div className="media-card-image-wrapper">
        <img src={coverImage} alt={media.title || 'No title'} className="media-card-image" />

        <div className="media-card-badges">
          {/* Áp dụng đúng cấu trúc các class CSS đã được định nghĩa trong home.css */}
          <span className={`media-card-badge card-badge media-card-badge--${media.isPremium ? 'premium' : 'free'} card-badge--${media.isPremium ? 'premium' : 'free'}`}>
            {media.isPremium ? 'Premium' : 'Free'}
          </span>
          <span className="badge-type">{media.type?.toUpperCase() || 'AUDIO'}</span>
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
        <h3 className="media-card-title" title={media.title || ''}>{media.title || 'Unknown Title'}</h3>
        <p className="media-card-artist">{media.artist || 'Unknown Artist'}</p>
        {media.duration && <span className="media-card-duration">{media.duration}</span>}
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