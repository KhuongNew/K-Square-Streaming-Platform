import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import SongTable from '../components/SongTable';
import '../assets/css/artist.css'; 
import '../assets/css/song-table.css';

const USE_MOCK = true;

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
  const [error, setError]     = useState(null);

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
        const headers = { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` };
        const [artistRes, mediaRes, albumsRes] = await Promise.all([
          fetch(`/api/media/artists/${artistId}`, { headers }),
          fetch(`/api/media/artists/${artistId}/media?limit=10`, { headers }),
          fetch(`/api/media/artists/${artistId}/albums?limit=10`, { headers })
        ]);

        if (!artistRes.ok) throw new Error(`HTTP ${artistRes.status}`);

        const artistJson = await artistRes.json();
        const mediaJson = mediaRes.ok ? await mediaRes.json() : [];
        const albumsJson = albumsRes.ok ? await albumsRes.json() : [];

        setData({
          artist: Array.isArray(artistJson) ? artistJson[0] : artistJson,
          media: Array.isArray(mediaJson) ? mediaJson : (mediaJson.data ?? []),
          albums: Array.isArray(albumsJson) ? albumsJson : (albumsJson.data ?? [])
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
    <span className="art-state__icon">⚠</span>
    <p className="art-state__text">Lỗi tải dữ liệu: {message}</p>
    <button className="art-btn art-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

export default function ArtistDetail() {
  const { artistId } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const { playSong, currentSong, isPlaying } = usePlayerStore();
  const { artist, media, albums, loading, error, refetch } = useArtistDetail(artistId);

  const handlePlayFirst = () => {
    const firstAudio = media.find(m => m.type !== 'VIDEO');
    if (!firstAudio) return;
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (firstAudio.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    playSong(firstAudio);
  };

  const handleAddToPlaylist = (track) => {
    alert(`Thêm "${track.title}" vào danh sách phát`);
  };

  const handleViewDetail = (track) => {
    navigate(`/media/${track.id}`);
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
          <span className="art-state__icon">🎤</span>
          <p className="art-state__text">Không tìm thấy thông tin nghệ sĩ.</p>
        </div>
      </div>
    );
  }

  const audioList = media.filter(m => m.type !== 'VIDEO');
  const videoList = media.filter(m => m.type === 'VIDEO');

  return (
    <div className="art-detail-page">
      <div className="art-header" style={{
        backgroundImage: `url('${artist.coverUrl}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}>
        <div className="art-header__overlay" />
        <div className="art-header__content">
          <img src={artist.avatarUrl} alt={artist.name} className="art-header__avatar" />

          <div className="art-header__meta">
            <h1 className="art-header__title">{artist.name}</h1>
            <p className="art-header__bio">{artist.bio || 'Chưa có thông tin tiểu sử.'}</p>

            <div className="art-header__actions">
              <button className="art-btn art-btn--pink art-btn--large" onClick={handlePlayFirst}>
                ▶ Phát bài đầu tiên
              </button>
            </div>
          </div>
        </div>
      </div>

      {audioList.length > 0 && (
        <div className="art-section ad-track-list-section" id="media" style={{ padding: '40px var(--art-padding, 40px)' }}>
          <div className="art-section-header">
            <h2 className="art-section-title">Bài hát phổ biến</h2>
            <button className="art-btn art-btn--outline" onClick={() => navigate(`/search?artist=${artist.id}`)}>
              Xem tất cả Media
            </button>
          </div>

          <SongTable
            songs={audioList}
            currentTrackId={currentSong?.id}
            isPlaying={isPlaying}
            onAddPlaylist={handleAddToPlaylist}
            onViewDetail={handleViewDetail}
            tableClassName="st"
            showArtistColumn={true}
          />
        </div>
      )}

      {albums.length > 0 && (
        <div className="art-section" id="albums">
          <h2 className="art-section-title">Album</h2>
          <div className="art-grid-albums">
            {albums.map((album) => (
              <div key={album.id} className="art-mini-album-card" onClick={() => navigate(`/albums/${album.id}`)}>
                <img src={album.cover} alt={album.title} className="art-mini-album-cover" />
                <h4 className="art-mini-album-title">{album.title}</h4>
                <p className="art-mini-album-meta">{new Date(album.releaseDate).getFullYear()} • {album.trackCount} bài</p>
                <button className="art-btn art-btn--outline" style={{width: '100%', marginTop: '8px'}}>Xem Album</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {videoList.length > 0 && (
        <div className="art-section" id="videos">
          <h2 className="art-section-title">Music Videos</h2>
          <div className="art-grid-videos">
            {videoList.map((video) => (
              <div key={video.id} className="art-video-card" onClick={() => navigate(`/media/${video.id}`)}>
                <img src={video.thumbnail} alt={video.title} className="art-video-thumbnail" />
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