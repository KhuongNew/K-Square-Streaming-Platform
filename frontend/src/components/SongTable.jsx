import React from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { favoriteMedia, unfavoriteMedia } from '../services/userLibraryApi';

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
  const user = useAuthStore(s => s.user);
  const { playSong, setPlaying } = usePlayerStore();
  const [favorites, setFavorites] = React.useState(() => new Set(initialFavoritedIds));

  React.useEffect(() => {
    setFavorites(new Set(initialFavoritedIds));
  }, [initialFavoritedIds]);

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  const handlePlayClick = (e, song) => {
    e.stopPropagation();
    
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (song.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }

    if (currentTrackId === song.id) {
      setPlaying(!isPlaying);
    } else {
      playSong(song);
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
      } else {
        await unfavoriteMedia(songId);
        if (onFavoriteRemove) onFavoriteRemove(songId);
      }
    } catch {
      setFavorites(prev => {
        const newSet = new Set(prev);
        if (wasFav) newSet.add(songId);
        else newSet.delete(songId);
        return newSet;
      });
    }
  };

  const handleAction = (e, action, song) => {
    e.stopPropagation();
    switch (action) {
      case 'playlist':
        if (onAddPlaylist) onAddPlaylist(song);
        break;
      case 'detail':
        if (onViewDetail) onViewDetail(song);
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
        <span className={`${tableClassName}-empty__icon`}>🎵</span>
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
            const isCurrentTrack = currentTrackId === song.id;
            const showPlayIcon = isCurrentTrack && isPlaying;
            const isFavorite = favorites.has(song.id);

            return (
              <tr
                key={song.id}
                className={`${tableClassName}-row ${isCurrentTrack ? `${tableClassName}-row--playing` : ''}`}
              >
                <td className={`${tableClassName}-col-num`}>
                  <span>{idx + 1}</span>
                </td>

                <td className={`${tableClassName}-col-title`}>
                  <div className={`${tableClassName}-image-wrapper`}>
                    <img
                      src={song.cover || `https://picsum.photos/56/56?random=${song.id}`}
                      alt={song.title}
                      className={`${tableClassName}-track-img`}
                    />
                    <button
                      className={`${tableClassName}-play-hover-btn`}
                      type="button"
                      onClick={(e) => handlePlayClick(e, song)}
                      title={isCurrentTrack && isPlaying ? 'Pause' : 'Play'}
                    >
                      <img
                        src={showPlayIcon ? '/Pause.svg' : '/Play.svg'}
                        alt={showPlayIcon ? 'Pause' : 'Play'}
                      />
                    </button>
                  </div>
                  <div className={`${tableClassName}-track-info`}>
                    <span className={`${tableClassName}-track-title`}>{song.title}</span>
                    {song.artist && (
                      <span className={`${tableClassName}-track-artist-mobile`}>{song.artist}</span>
                    )}
                  </div>
                </td>

                {showArtistColumn && (
                  <td className={`${tableClassName}-col-artist`}>
                    {song.artist}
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
                  <button
                    className={`${tableClassName}-icon-btn`}
                    onClick={(e) => handleToggleFav(e, song.id)}
                    title={isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}
                  >
                    <img src={isFavorite ? '/hearted.svg' : '/heart.svg'} alt="Favorite" />
                  </button>
                  
                  {onAddPlaylist && (
                    <button
                      className={`${tableClassName}-icon-btn`}
                      onClick={(e) => handleAction(e, 'playlist', song)}
                      title="Thêm vào Playlist"
                    >
                      <img src="/playlist.svg" alt="Playlist" />
                    </button>
                  )}

                  {onViewDetail && (
                    <button
                      className={`${tableClassName}-icon-btn`}
                      onClick={(e) => handleAction(e, 'detail', song)}
                      title="Xem chi tiết"
                    >
                      <img src="/info.svg" alt="Info" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}