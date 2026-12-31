import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from './ToastProvider';
import ArtistLinks from './ArtistLinks';
import { resolveApiUrl } from '../services/apiClient';
import { normalizeMediaItem } from '../services/catalogApi';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  unfavoriteMedia
} from '../services/userLibraryApi';
import { formatDuration, labelFromEnum } from '../utils/formatters';
import MoodBadge from './smartmood/MoodBadge';
import RecommendationFeedback from './smartmood/RecommendationFeedback';
import { formatPercent } from '../constants/smartMood';
import '../assets/css/MediaCard.css';

/**
 * `recommendation` (tuỳ chọn): { strategy, moodContext, promptText } — khi truyền vào,
 * thẻ hiện thêm lý do gợi ý + nút 👍/👎 (Smart Mood).
 */
const MediaCard = ({ media, onPlayOverride, queue = [], recommendation = null }) => {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((state) => state.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  if (!media) return null;

  const item = normalizeMediaItem(media);
  const normalizedQueue = (queue.length ? queue : [media]).map(normalizeMediaItem);
  const [isFav, setIsFav] = useState(item.isFavorite || false);
  const isCurrentMedia = currentSong?.id === item.id;

  const handlePlayClick = (e) => {
    e.stopPropagation();

    if (onPlayOverride) {
      if (isCurrentMedia) {
        setPlaying(!isPlaying);
      } else {
        onPlayOverride(e, item);
      }
      return;
    }

    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    const isPremiumItem = item.isPremium || item.access_tier === 'PREMIUM';
    if (isPremiumItem && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }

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
      notify(next ? 'Đã thêm vào yêu thích' : 'Đã bỏ khỏi yêu thích', 'success');
    } catch (error) {
      setIsFav(!next);
      notify(error.message || 'Không cập nhật được yêu thích', 'error');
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
      notify(`Đã thêm "${item.title}" vào playlist.`, 'success');
    } catch (error) {
      notify(error.message || 'Không thêm được vào playlist', 'error');
    }
  };

  const handleViewDetails = () => {
    navigate(`/media/${item.id}`);
  };

  const coverImage = item.cover || item.image || resolveApiUrl(item.cover_url) || '/album.svg';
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
            alt={item.title || 'Media cover'}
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
          <span className={`media-card-badge card-badge media-card-badge--${isPremiumTier ? 'premium' : 'free'} card-badge--${isPremiumTier ? 'premium' : 'free'}`}>
            {item.access_tier ? labelFromEnum(item.access_tier) : (isPremiumTier ? 'Premium' : 'Free')}
          </span>
          <span className="badge-type">
            {item.media_type ? labelFromEnum(item.media_type) : (item.type?.toUpperCase() || 'AUDIO')}
          </span>
          <MoodBadge mood={item.mood_label} confidence={item.mood_confidence} />
        </div>

        <button
          type="button"
          className="media-play-hover-btn play-hover-btn"
          onClick={handlePlayClick}
          title={isCurrentMedia && isPlaying ? 'Tạm dừng' : 'Phát'}
          aria-label={isCurrentMedia && isPlaying ? `Tạm dừng ${item.title || ''}` : `Phát ${item.title || ''}`}
        >
          <img
            src={isCurrentMedia && isPlaying ? '/Pause.svg' : '/Play.svg'}
            alt=""
            style={!(isCurrentMedia && isPlaying) ? { marginLeft: '2px' } : {}}
          />
        </button>
      </div>

      <div className="media-card-info">
        <h3 className="media-card-title" title={item.title || ''}>
          <Link to={`/media/${item.id}`} onClick={(e) => e.stopPropagation()}>
            {item.title || 'Chưa có tiêu đề'}
          </Link>
        </h3>
        <p className="media-card-artist" title={item.artist || ''}>
          <ArtistLinks artists={item.artistLinks} fallback={item.artist || 'Nghệ sĩ'} />
        </p>
        <div className="media-card-meta-info">
          {Number(item.duration_seconds) > 0 ? (
            <span className="media-card-duration">{formatDuration(item.duration_seconds)}</span>
          ) : (
            Boolean(item.duration) && <span className="media-card-duration">{item.duration}</span>
          )}
        </div>
      </div>

      {recommendation && (
        <div className="sm-card-reason">
          {(item.explanation || Number(item.similarity_score) > 0) && (
            <p className="sm-card-reason__text" title={item.explanation || ''}>
              {item.explanation || `Tương đồng ${formatPercent(item.similarity_score)}`}
            </p>
          )}
          <RecommendationFeedback
            mediaId={item.id}
            moodContext={recommendation.moodContext || item.mood_label}
            promptText={recommendation.promptText}
            strategyUsed={recommendation.strategy}
            compact
          />
        </div>
      )}

      <div className="media-card-actions">
        <button
          type="button"
          className="action-icon-btn"
          onClick={handleFavorite}
          title={isFav ? 'Bỏ yêu thích' : 'Yêu thích'}
          aria-label={isFav ? 'Bỏ yêu thích' : 'Yêu thích'}
        >
          <img src={isFav ? '/hearted.svg' : '/heart.svg'} alt="" />
        </button>
        <button
          type="button"
          className="action-icon-btn"
          onClick={handleAddToPlaylist}
          title="Thêm vào Playlist"
          aria-label="Thêm vào Playlist"
        >
          <img src="/AddtoPlaylist.svg" alt="" />
        </button>
        <button
          type="button"
          className="btn-detail-link"
          onClick={(e) => { e.stopPropagation(); handleViewDetails(); }}
        >
          Chi tiết
        </button>
      </div>
    </div>
  );
};

export default MediaCard;
