import React from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from './ToastProvider';
import ArtistLinks from './ArtistLinks';
import { addMediaToDefaultPlaylist, favoriteMedia, unfavoriteMedia } from '../services/userLibraryApi';

export default function SongTable({
  songs = [],
  currentTrackId = null,
  isPlaying = false,
  onPlay,
  onRemove,
  onAddPlaylist,
  onViewDetail,
  onFavoriteRemove,
  showArtistColumn = true,
  showRemoveBtn = false,
  tableClassName = 'st',
  isLoading = false,
  isEmpty = false,
  emptyMessage = 'Không có bài hát nào.',
  skeletonRows = 6,
  initialFavoritedIds = [],
}) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore(s => s.user);
  const { playSong, setPlaying } = usePlayerStore();
  const [favorites, setFavorites] = React.useState(() => new Set(initialFavoritedIds));

  React.useEffect(() => {
    setFavorites(new Set(initialFavoritedIds));
  }, [initialFavoritedIds]);

  const formatDuration = (seconds) => {
    const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  const handlePlayClick = (e, song) => {
    e.stopPropagation();
    
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (song.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }

    if (String(currentTrackId) === String(song.id)) {
      setPlaying(!isPlaying);
    } else {
      const playableQueue = songs.filter((item) => !item.isPremium || hasPremiumAccess);
      playSong(song, playableQueue.length ? playableQueue : [song]);
    }

    if (onPlay) {
      onPlay(song);
    }
  };

  const handleToggleFav = async (e, songId) => {
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }

    const wasFav = favorites.has(songId);
    const nowFav = !wasFav;

    setFavorites(prev => {
      const newSet = new Set(prev);
      if (nowFav) newSet.add(songId);
      else newSet.delete(songId);
      return newSet;
    });

    try {
      if (nowFav) {
        await favoriteMedia(songId);
        notify('Đã thêm vào yêu thích', 'success');
      } else {
        await unfavoriteMedia(songId);
        notify('Đã bỏ khỏi yêu thích', 'success');
        if (onFavoriteRemove) onFavoriteRemove(songId);
      }
    } catch (error) {
      setFavorites(prev => {
        const newSet = new Set(prev);
        if (wasFav) newSet.add(songId);
        else newSet.delete(songId);
        return newSet;
      });
      notify(error?.message || 'Không cập nhật được yêu thích', 'error');
    }
  };

  const handleAction = async (e, action, song) => {
    e.stopPropagation();
    switch (action) {
      case 'playlist':
        if (onAddPlaylist) {
          onAddPlaylist(song);
        } else {
          if (!user) {
            navigate('/login');
            return;
          }
          try {
            await addMediaToDefaultPlaylist(song.id);
            notify(`Đã thêm "${song.title}" vào playlist.`, 'success');
          } catch (err) {
            notify(err?.message || 'Không thêm được vào playlist', 'error');
          }
        }
        break;
      case 'detail':
        if (onViewDetail) onViewDetail(song);
        else navigate(`/media/${song.id}`);
        break;
      default:
        break;
    }
  };

  const SkeletonRow = () => (
    <tr className={`${tableClassName}-skeleton-row`}>
      <td className={`${tableClassName}-col-num`}>
        <div className={`${tableClassName}-skeleton ${tableClassName}-skeleton--short`} />
      </td>
      <td className={`${tableClassName}-col-title`}>
        <div className={`${tableClassName}-skeleton ${tableClassName}-skeleton--cover`} style={{ marginRight: '12px' }} />
        <div className={`${tableClassName}-skeleton ${tableClassName}-skeleton--line`} />
      </td>
      {showArtistColumn && (
        <td className={`${tableClassName}-col-artist`}>
          <div className={`${tableClassName}-skeleton ${tableClassName}-skeleton--line`} />
        </td>
      )}
      <td className={`${tableClassName}-col-duration`}>
        <div className={`${tableClassName}-skeleton ${tableClassName}-skeleton--short`} />
      </td>
      <td className={`${tableClassName}-col-access`}>
        <div className={`${tableClassName}-skeleton ${tableClassName}-skeleton--badge`} />
      </td>
      <td className={`${tableClassName}-col-actions`}>
        <div className={`${tableClassName}-skeleton ${tableClassName}-skeleton--actions`} />
      </td>
    </tr>
  );

  if (isEmpty && !isLoading) {
    return (
      <div className={`${tableClassName}-empty`}>
        <img src="/album.svg" alt="" className={`${tableClassName}-empty__icon`} />
        <p className={`${tableClassName}-empty__text`}>{emptyMessage}</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className={`${tableClassName}-wrapper`}>
        <table className={`${tableClassName}-table`}>
          <thead>
            <tr>
              <th className={`${tableClassName}-th-num`}>#</th>
              <th className={`${tableClassName}-th-title`}>Tên bài</th>
              {showArtistColumn && <th className={`${tableClassName}-th-artist`}>Nghệ sĩ</th>}
              <th className={`${tableClassName}-th-duration`}>Thời lượng</th>
              <th className={`${tableClassName}-th-access`}>Truy cập</th>
              <th className={`${tableClassName}-th-actions`}></th>
            </tr>
          </thead>
          <tbody>
            {Array(skeletonRows)
              .fill(0)
              .map((_, i) => (
                <SkeletonRow key={i} />
              ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={`${tableClassName}-wrapper`}>
      <table className={`${tableClassName}-table`}>
        <thead>
          <tr>
            <th className={`${tableClassName}-th-num`}>#</th>
            <th className={`${tableClassName}-th-title`}>Tên bài</th>
            {showArtistColumn && <th className={`${tableClassName}-th-artist`}>Nghệ sĩ</th>}
            <th className={`${tableClassName}-th-duration`}>Thời lượng</th>
            <th className={`${tableClassName}-th-access`}>Truy cập</th>
            <th className={`${tableClassName}-th-actions`}></th>
          </tr>
        </thead>
        <tbody>
          {songs.map((song, idx) => {
            const isCurrentTrack = String(currentTrackId) === String(song.id);
            const showPlayIcon = isCurrentTrack && isPlaying;
            const isFavorite = favorites.has(song.id);
            const fullArtistLabel = Array.isArray(song.artistLinks) && song.artistLinks.length
              ? song.artistLinks.map((a) => a.name).join(', ')
              : (song.artist || 'Unknown Artist');

            return (
              <tr
                key={song.id}
                className={`${tableClassName}-row ${isCurrentTrack ? `${tableClassName}-row--playing` : ''}`}
              >
                <td className={`${tableClassName}-col-num`}>
                  <span>{idx + 1}</span>
                </td>

                <td className={`${tableClassName}-col-title`}>
                  <div className={`${tableClassName}-title-flex`}>
                    <div className={`${tableClassName}-image-wrapper`}>
                      <img
                        src={song.cover || song.image || '/album.svg'}
                        alt={song.title}
                        className={`${tableClassName}-track-img`}
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = '/album.svg';
                        }}
                      />
                      <button
                        className={`${tableClassName}-play-hover-btn`}
                        type="button"
                        onClick={(e) => handlePlayClick(e, song)}
                        title={isCurrentTrack && isPlaying ? 'Tạm dừng' : 'Phát'}
                        aria-label={isCurrentTrack && isPlaying ? `Tạm dừng ${song.title}` : `Phát ${song.title}`}
                      >
                        <img
                          src={showPlayIcon ? '/Pause.svg' : '/Play.svg'}
                          alt=""
                        />
                      </button>
                    </div>
                    <div className={`${tableClassName}-track-info`}>
                      <button
                        type="button"
                        className={`${tableClassName}-track-title ${tableClassName}-track-title-link`}
                        title={`Xem chi tiết: ${song.title}`}
                        onClick={(e) => handleAction(e, 'detail', song)}
                      >
                        {song.title}
                      </button>
                      {fullArtistLabel && (
                        <span className={`${tableClassName}-track-artist-mobile`} title={fullArtistLabel}>
                          <ArtistLinks artists={song.artistLinks} fallback={song.artist} />
                        </span>
                      )}
                    </div>
                  </div>
                </td>

                {showArtistColumn && (
                  <td className={`${tableClassName}-col-artist`} title={fullArtistLabel}>
                    <div className={`${tableClassName}-artist-ellipsis`} title={fullArtistLabel}>
                      <ArtistLinks artists={song.artistLinks} fallback={song.artist} />
                    </div>
                    {fullArtistLabel.length > 24 && (
                      <div className={`${tableClassName}-artist-tooltip`} role="tooltip">
                        {fullArtistLabel}
                      </div>
                    )}
                  </td>
                )}

                <td className={`${tableClassName}-col-duration`}>
                  {formatDuration(song.duration)}
                </td>

                <td className={`${tableClassName}-col-access`}>
                  <span className={`${tableClassName}-badge ${tableClassName}-badge--${song.isPremium ? 'premium' : 'free'}`}>
                    {song.isPremium ? 'Premium' : 'Free'}
                  </span>
                </td>

                <td className={`${tableClassName}-col-actions`}>
                  <div className={`${tableClassName}-col-actions-inner`}>
                    <button
                      type="button"
                      className={`${tableClassName}-icon-btn`}
                      onClick={(e) => handleToggleFav(e, song.id)}
                      title={isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}
                      aria-label={isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}
                    >
                      <img src={isFavorite ? '/hearted.svg' : '/heart.svg'} alt="" />
                    </button>

                    <button
                      type="button"
                      className={`${tableClassName}-icon-btn`}
                      onClick={(e) => handleAction(e, 'playlist', song)}
                      title="Thêm vào Playlist"
                      aria-label="Thêm vào Playlist"
                    >
                      <img src="/playlist.svg" alt="" />
                    </button>

                    {showRemoveBtn && onRemove && (
                      <button
                        type="button"
                        className={`${tableClassName}-icon-btn ${tableClassName}-icon-btn--danger`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemove(song.id);
                        }}
                        title="Xóa khỏi playlist"
                        aria-label="Xóa khỏi playlist"
                      >
                        <img src="/trash.svg" alt="" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}