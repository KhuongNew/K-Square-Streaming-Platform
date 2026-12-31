import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import MediaCard from '../components/MediaCard';
import LoadingState from '../components/LoadingState';
import ErrorState from '../components/ErrorState';
import {
  listPublicAlbums,
  listPublicArtists,
  listPublicMedia,
  normalizeAlbum,
  normalizeArtist,
  normalizeMediaItem
} from '../services/catalogApi';
import { listPopularMedia, listTrendingMedia } from '../services/mediaApi';
import '../assets/css/home.css';

const CATEGORY_CONFIG = {
  'weekly-top': { title: 'Bài Hát Top Tuần', kind: 'media', loader: 'popular' },
  'new-releases': { title: 'Bài Hát Phát Hành Mới', kind: 'media', loader: 'new' },
  trending: { title: 'Bài Hát Xu Hướng', kind: 'media', loader: 'trending' },
  videos: { title: 'Video Âm Nhạc', kind: 'media', loader: 'videos' },
  artists: { title: 'Nghệ Sĩ', kind: 'artists' },
  albums: { title: 'Album', kind: 'albums' }
};

function MediaList() {
  const { type } = useParams();
  const navigate = useNavigate();
  const config = useMemo(() => CATEGORY_CONFIG[type], [type]);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!config) {
      navigate('/not-found', { replace: true });
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (config.kind === 'artists') {
        const result = await listPublicArtists({ limit: 48, offset: 0 });
        setItems((result.items || []).map(normalizeArtist));
        return;
      }

      if (config.kind === 'albums') {
        const result = await listPublicAlbums({ limit: 48, offset: 0 });
        setItems((result.items || []).map(normalizeAlbum));
        return;
      }

      if (config.loader === 'popular') {
        const result = await listPopularMedia({ limit: 48, mediaType: 'AUDIO' });
        setItems((result.items || result.media || []).map(normalizeMediaItem));
        return;
      }

      if (config.loader === 'trending') {
        const result = await listTrendingMedia({ limit: 48, mediaType: 'AUDIO', window: '7d' });
        setItems((result.items || result.media || []).map(normalizeMediaItem));
        return;
      }

      const result = await listPublicMedia({
        type: config.loader === 'videos' ? 'VIDEO' : 'AUDIO',
        limit: 48,
        offset: 0
      });
      setItems((result.items || []).map(normalizeMediaItem));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [config, navigate]);

  useEffect(() => {
    load();
  }, [load]);

  if (!config) return null;

  return (
    <div className="media-list-page" style={{ padding: '40px 20px' }}>
      <button
        onClick={() => navigate(-1)}
        style={{
          background: 'none',
          border: '1px solid var(--text-pink, #ff4081)',
          color: 'inherit',
          padding: '8px 16px',
          borderRadius: '20px',
          cursor: 'pointer',
          marginBottom: '30px',
          fontSize: '14px'
        }}
      >
        ← Quay lại
      </button>

      <div className="section-header" style={{ marginBottom: '30px' }}>
        <h2 className="section-title">
          Danh Sách <span className="text-pink">{config.title}</span>
        </h2>
      </div>

      {loading && <LoadingState label="Đang tải dữ liệu..." />}
      {!loading && error && <ErrorState error={error} onRetry={load} />}
      {!loading && !error && items.length === 0 && (
        <div className="empty-state">Chưa có dữ liệu để hiển thị.</div>
      )}

      {!loading && !error && config.kind === 'media' && (
        <div className="home-grid-6">
          {items.map((item) => <MediaCard key={item.id} media={item} queue={items} />)}
        </div>
      )}

      {!loading && !error && config.kind === 'artists' && (
        <div className="artists-grid">
          {items.map((artist) => (
            <button key={artist.id} className="artist-card" onClick={() => navigate(`/artists/${artist.id}`)}>
              <img
                src={artist.avatarUrl}
                alt={artist.name}
                className="artist-avatar"
                onError={(event) => {
                  event.currentTarget.onerror = null;
                  event.currentTarget.src = '/default_user_image.svg';
                }}
              />
              <h3 className="artist-name">{artist.name}</h3>
            </button>
          ))}
        </div>
      )}

      {!loading && !error && config.kind === 'albums' && (
        <div className="music-grid">
          {items.map((album) => (
            <button key={album.id} className="music-card" onClick={() => navigate(`/albums/${album.id}`)}>
              <div className="music-card-image-wrapper">
                <img
                  src={album.cover}
                  alt={album.title}
                  className="music-card-image"
                  onError={(event) => {
                    event.currentTarget.onerror = null;
                    event.currentTarget.src = '/album.svg';
                  }}
                />
              </div>
              <h3 className="music-card-title">{album.title}</h3>
              <p className="music-card-artist">{album.artists?.join(', ') || 'Unknown Artist'}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default MediaList;
