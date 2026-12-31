import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import SongTable from '../components/SongTable';
import {
  getPublicAlbumTracks,
  getPublicArtist,
  getPublicArtistAlbums,
  getPublicArtistMedia,
  normalizeAlbum,
  normalizeArtist,
  normalizeMediaItem
} from '../services/catalogApi';
import {
  addMediaToDefaultPlaylist,
  followArtist,
  getFavoriteIds,
  getFollowedArtistIds,
  unfollowArtist
} from '../services/userLibraryApi';
import '../assets/css/artist.css';
import '../assets/css/album.css';

const USE_MOCK = false;

const MOCK_ARTIST_DETAIL = {
  1: {
    artist: {
      id: 1,
      name: 'The Weeknd',
      avatarUrl: 'https://picsum.photos/250/250?random=11',
      coverUrl: 'https://picsum.photos/1200/400?random=11',
      bio: 'Abel Makkonen Tesfaye, known professionally as The Weeknd, is a Canadian singer, songwriter, and record producer.',
    },
    media: [
      { id: 101, title: 'Starboy (feat. Daft Punk)', artist: 'The Weeknd', duration: 230, isPremium: false, type: 'AUDIO', cover: 'https://picsum.photos/50/50?random=1' },
      { id: 102, title: 'Party Monster', artist: 'The Weeknd', duration: 249, isPremium: true, type: 'AUDIO', cover: 'https://picsum.photos/50/50?random=1' },
      { id: 103, title: 'Blinding Lights', artist: 'The Weeknd', duration: 200, isPremium: false, type: 'AUDIO', cover: 'https://picsum.photos/50/50?random=2' },
      { id: 104, title: 'Save Your Tears (Music Video)', artist: 'The Weeknd', duration: 245, isPremium: false, type: 'VIDEO', thumbnail: 'https://picsum.photos/300/150?random=11v' },
    ],
    albums: [
      { id: 1, title: 'Starboy', cover: 'https://picsum.photos/300/300?random=1', releaseDate: '2016-11-25', trackCount: 18, type: 'ALBUM' },
      { id: 2, title: 'After Hours', cover: 'https://picsum.photos/300/300?random=2', releaseDate: '2020-03-20', trackCount: 14, type: 'ALBUM' },
      { id: 3, title: 'Dawn FM', cover: 'https://picsum.photos/300/300?random=3', releaseDate: '2022-01-07', trackCount: 16, type: 'ALBUM' }
    ]
  }
};

function useArtistDetail(artistId) {
  const [data, setData] = useState({ artist: null, media: [], albums: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (USE_MOCK) {
        await new Promise(r => setTimeout(r, 400));
        const found = MOCK_ARTIST_DETAIL[artistId];
        if (!found) throw new Error('Nghệ sĩ không tồn tại');
        setData(found);
      } else {
        const [artistJson, mediaJson, albumsJson] = await Promise.all([
          getPublicArtist(artistId),
          getPublicArtistMedia(artistId, { limit: 10 }).catch(() => []),
          getPublicArtistAlbums(artistId, { limit: 10 }).catch(() => [])
        ]);

        setData({
          artist: normalizeArtist(artistJson),
          media: (Array.isArray(mediaJson) ? mediaJson : []).map(normalizeMediaItem),
          albums: (Array.isArray(albumsJson) ? albumsJson : []).map(normalizeAlbum)
        });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [artistId]);

  useEffect(() => { load(); }, [load, artistId]);
  return { ...data, loading, error, refetch: load };
}

const SkeletonHeader = () => (
  <div className="art-detail-skeleton-header">
    <div className="art-skeleton-bg" />
    <div className="art-skeleton-content">
      <div className="art-skeleton-avatar" />
      <div className="art-skeleton-text">
        <div className="art-skeleton-line art-skeleton-line--wide" />
        <div className="art-skeleton-line art-skeleton-line--narrow" />
      </div>
    </div>
  </div>
);

const ErrorBlock = ({ message, onRetry }) => (
  <div className="art-state art-state--error">
    <img src="/info.svg" alt="" className="art-state__icon-img" />
    <p className="art-state__text">Lỗi tải dữ liệu: {message}</p>
    <button type="button" className="art-btn art-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

export default function ArtistDetail() {
  const { artistId } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore(s => s.user);
  const { playSong, currentSong, isPlaying, setPlaying } = usePlayerStore();
  const { artist, media, albums, loading, error, refetch } = useArtistDetail(artistId);
  const [loadingAlbumId, setLoadingAlbumId] = useState(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [followBusy, setFollowBusy] = useState(false);
  const [favoritedIds, setFavoritedIds] = useState([]);

  useEffect(() => {
    if (artist) {
      setFollowerCount(Number(artist.followerCount || 0));
    }
  }, [artist]);

  useEffect(() => {
    if (!user) {
      setIsFollowing(false);
      setFavoritedIds([]);
      return;
    }
    getFollowedArtistIds()
      .then((ids) => setIsFollowing(ids.map(Number).includes(Number(artistId))))
      .catch(() => {});
    getFavoriteIds()
      .then((ids) => setFavoritedIds(ids.map(Number)))
      .catch(() => {});
  }, [user, artistId]);

  const handleToggleFollow = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (followBusy || !artist) return;
    setFollowBusy(true);
    const next = !isFollowing;
    setIsFollowing(next);
    setFollowerCount((c) => Math.max(0, c + (next ? 1 : -1)));
    try {
      const res = next ? await followArtist(artist.id) : await unfollowArtist(artist.id);
      setIsFollowing(Boolean(res.isFollowing));
      setFollowerCount(Number(res.followerCount ?? followerCount));
      notify(next ? `Đang theo dõi ${artist.name}` : `Đã bỏ theo dõi ${artist.name}`, 'success');
    } catch (err) {
      setIsFollowing(!next);
      setFollowerCount((c) => Math.max(0, c + (next ? -1 : 1)));
      notify(err?.message || 'Không cập nhật được trạng thái theo dõi', 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const audioList = media.filter(m => m.type !== 'VIDEO');
  const videoList = media.filter(m => m.type === 'VIDEO');

  const handlePlayFirst = () => {
    const firstAudio = audioList[0];
    if (!firstAudio) return;
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (firstAudio.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    playSong(firstAudio, audioList);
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

  const handleToggleAlbumPlay = async (e, album) => {
    e.stopPropagation();
    const isThisAlbumLoaded = String(currentSong?.albumId || currentSong?.album_id) === String(album.id);
    if (isThisAlbumLoaded) {
      setPlaying(!isPlaying);
      return;
    }
    if (loadingAlbumId === album.id) return;
    setLoadingAlbumId(album.id);
    try {
      const rawTracks = await getPublicAlbumTracks(album.id);
      const tracks = (Array.isArray(rawTracks) ? rawTracks : []).map((t) => ({
        ...normalizeMediaItem(t),
        albumId: album.id
      }));
      if (!tracks.length) {
        notify('Album này hiện chưa có bài hát nào.', 'info');
        return;
      }
      const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
      const playable = tracks.filter((t) => !t.isPremium || hasPremiumAccess);
      if (!playable.length) {
        navigate('/plans');
        return;
      }
      playSong(playable[0], playable);
    } catch (err) {
      notify(err?.message || 'Không thể phát album này.', 'error');
    } finally {
      setLoadingAlbumId(null);
    }
  };

  if (loading) {
    return (
      <div className="art-detail-page">
        <SkeletonHeader />
        <div className="art-section">
          <SongTable isLoading={true} tableClassName="st" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="art-detail-page">
        <ErrorBlock message={error} onRetry={refetch} />
      </div>
    );
  }

  if (!artist) {
    return (
      <div className="art-detail-page">
        <div className="art-state art-state--empty">
          <img src="/artist.svg" alt="" className="art-state__icon-img" />
          <p className="art-state__text">Không tìm thấy thông tin nghệ sĩ.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="art-detail-page">
      <div className="art-header" style={{
        backgroundImage: `url('${artist.coverUrl}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}>
        <div className="art-header__overlay" />
        <div className="art-header__content">
          <img
            src={artist.avatarUrl}
            alt={artist.name}
            className="art-header__avatar"
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = '/default_user_image.svg';
            }}
          />

          <div className="art-header__meta">
            <h1 className="art-header__title">{artist.name}</h1>
            <div className="art-header__stats" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', margin: '6px 0 12px', fontSize: '14px', color: 'rgba(255,255,255,0.75)' }}>
              <strong style={{ color: '#fff' }}>{followerCount.toLocaleString('vi-VN')} người theo dõi</strong>
              <span>•</span>
              <span>{artist.mediaCount || audioList.length} bài hát</span>
              <span>•</span>
              <span>{artist.albumCount || albums.length} album</span>
            </div>
            <p className="art-header__bio">{artist.bio || 'Chưa có thông tin tiểu sử.'}</p>

            <div className="art-header__actions" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
              <button type="button" className="art-btn art-btn--pink art-btn--large" onClick={handlePlayFirst}>
                <img src="/Play.svg" alt="" className="btn-inline-icon" />
                Phát bài đầu tiên
              </button>
              <button
                type="button"
                className={`art-btn art-btn--large ${isFollowing ? 'art-btn--following' : 'art-btn--outline'}`}
                onClick={handleToggleFollow}
                disabled={followBusy}
              >
                {isFollowing ? '✓ Đang theo dõi' : '+ Theo dõi'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {audioList.length > 0 && (
        <div className="art-section ad-track-list-section" id="media" style={{ padding: '40px var(--art-padding, 40px)' }}>
          <div className="art-section-header">
            <h2 className="art-section-title">Bài hát phổ biến</h2>
            <button type="button" className="art-btn art-btn--outline" onClick={() => navigate(`/search?q=${encodeURIComponent(artist.name)}`)}>
              Xem tất cả Media
            </button>
          </div>

          <SongTable
            songs={audioList}
            currentTrackId={currentSong?.id}
            isPlaying={isPlaying}
            initialFavoritedIds={favoritedIds}
            onAddPlaylist={handleAddToPlaylist}
            onViewDetail={handleViewDetail}
            tableClassName="st"
            showArtistColumn={true}
          />
        </div>
      )}

      {albums.length > 0 && (
        <div className="art-section" id="albums">
          <h2 className="art-section-title">Album nổi bật của <span className="art-title-accent">{artist.name}</span></h2>
          <div className="art-grid-albums">
            {albums.map((album) => {
              const isAlbumLoaded = String(currentSong?.albumId || currentSong?.album_id) === String(album.id);
              const isAlbumPlaying = isAlbumLoaded && isPlaying;
              const year = album.releaseDate ? new Date(album.releaseDate).getFullYear() : '';
              return (
                <div
                  key={album.id}
                  className={`art-mini-album-card ${isAlbumPlaying ? 'is-playing' : ''}`}
                  onClick={() => navigate(`/albums/${album.id}`)}
                >
                  <div className="art-mini-album-cover-wrap">
                    <img
                      src={album.cover}
                      alt={album.title}
                      className="art-mini-album-cover"
                      onError={(event) => {
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = '/album.svg';
                      }}
                    />
                    <button
                      type="button"
                      className={`art-album-hover-play ${isAlbumPlaying ? 'is-active' : ''}`}
                      onClick={(e) => handleToggleAlbumPlay(e, album)}
                      title={isAlbumPlaying ? 'Tạm dừng album' : 'Phát album'}
                      aria-label={isAlbumPlaying ? 'Tạm dừng album' : 'Phát album'}
                    >
                      <img src={isAlbumPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                    </button>
                  </div>
                  <h4 className="art-mini-album-title" title={album.title}>{album.title}</h4>
                  <p className="art-mini-album-meta">
                    {year ? `${year} • ` : ''}{album.trackCount} bài{album.favoriteCount > 0 ? ` • ♥ ${album.favoriteCount}` : ''}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {videoList.length > 0 && (
        <div className="art-section" id="videos">
          <h2 className="art-section-title">Music Videos</h2>
          <div className="art-grid-videos">
            {videoList.map((video) => (
              <div key={video.id} className="art-video-card" onClick={() => navigate(`/media/${video.id}`)}>
                <img src={video.thumbnail || video.image || '/album.svg'} alt={video.title} className="art-video-thumbnail" />
                <div className="art-video-info">
                  <h4 className="art-video-title">{video.title}</h4>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
