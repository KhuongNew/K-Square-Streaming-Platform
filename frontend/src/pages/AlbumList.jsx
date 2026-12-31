import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { listPublicAlbums, normalizeAlbum } from '../services/catalogApi';
import ArtistLinks from '../components/ArtistLinks';
import { getCached, setCached } from '../utils/pageCache';
import { scrollToTop } from '../utils/scroll';
import '../assets/css/album.css';

const USE_MOCK = false;

const MOCK_ALBUMS = [
  { id: 1, title: 'Starboy', artists: ['The Weeknd'], cover: 'https://picsum.photos/300/300?random=1', type: 'ALBUM', releaseDate: '2016-11-25', trackCount: 18, totalDuration: 3600, description: 'Starboy is the third studio album by Canadian singer The Weeknd.', tracks: [] },
  { id: 2, title: 'After Hours', artists: ['The Weeknd'], cover: 'https://picsum.photos/300/300?random=2', type: 'ALBUM', releaseDate: '2020-03-20', trackCount: 14, totalDuration: 3480, description: 'After Hours is the fourth studio album by The Weeknd.', tracks: [] }
];

function useAlbumList() {
  const [page, setPage] = useState(1);
  const limit = 24;
  const initialCached = getCached(`albums_p_${page}`, 120000);
  const [albums, setAlbums] = useState(() => initialCached?.albums || []);
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState(null);
  const [totalPages, setTotalPages] = useState(() => initialCached?.totalPages || 1);

  const load = useCallback(async () => {
    const cacheKey = `albums_p_${page}`;
    const cached = getCached(cacheKey, 120000);
    if (cached) {
      setAlbums(cached.albums);
      setTotalPages(cached.totalPages);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const result = await listPublicAlbums({ page, limit });
      const items = (result.items || []).map(normalizeAlbum);
      const total = result.pagination?.total || items.length;
      const pages = Math.max(1, result.pagination?.totalPages || Math.ceil(total / limit));
      setAlbums(items);
      setTotalPages(pages);
      setCached(cacheKey, { albums: items, totalPages: pages });
    } catch (e) {
      if (!cached) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);
  const goToPage = useCallback((nextOrUpdater) => {
    setPage((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      return Math.max(1, next);
    });
    scrollToTop('smooth');
  }, []);
  return { albums, loading, error, refetch: load, page, setPage: goToPage, totalPages };
}

function AlbumCard({ album }) {
  const navigate = useNavigate();

  const handleViewAlbum = () => {
    navigate(`/albums/${album.id}`);
  };

  const formatDate = (dateStr) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('vi-VN', { year: 'numeric', month: 'numeric', day: 'numeric' });
  };

  const formatDuration = (seconds) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hrs}h ${mins}m`;
  };

  return (
    <div className="alb-card" onClick={handleViewAlbum}>
      <div className="alb-card__cover-wrapper">
        <img
          src={album.cover}
          alt={album.title}
          className="alb-card__cover"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/album.svg';
          }}
        />
        <div className="alb-card__overlay" />
      </div>

      <div className="alb-card__body">
        <div className="alb-card__meta">
          <span className={`alb-badge alb-badge--${album.type.toLowerCase()}`}>
            {album.type}
          </span>
          <span className="alb-card__release">
            {formatDate(album.releaseDate)}
          </span>
        </div>

        <h3 className="alb-card__title" title={album.title}>{album.title}</h3>
        <p className="alb-card__artists" title={album.artists.join(', ')}>
          <ArtistLinks artists={album.artistLinks} fallback={album.artists.join(', ')} />
        </p>

        <div className="alb-card__stats">
          <span>{album.trackCount} bài hát</span>
          <span>•</span>
          <span>{formatDuration(album.totalDuration || 0)}</span>
        </div>

        <div className="alb-card__actions">
          <button
            type="button"
            className="alb-btn alb-btn--pink"
            onClick={(event) => {
              event.stopPropagation();
              handleViewAlbum();
            }}
            title="Mở album"
          >
            Xem Album
          </button>
        </div>
      </div>
    </div>
  );
}

const SkeletonCard = () => (
  <div className="alb-skeleton">
    <div className="alb-skeleton__cover" />
    <div className="alb-skeleton__line alb-skeleton__line--wide" />
    <div className="alb-skeleton__line alb-skeleton__line--narrow" />
    <div className="alb-skeleton__line alb-skeleton__line--short" />
  </div>
);

const ErrorBlock = ({ message, onRetry }) => (
  <div className="alb-state alb-state--error">
    <img src="/info.svg" alt="" className="alb-state__icon-img" />
    <p className="alb-state__text">Lỗi tải dữ liệu: {message}</p>
    <button type="button" className="alb-btn alb-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

const EmptyBlock = () => (
  <div className="alb-state alb-state--empty">
    <img src="/album.svg" alt="" className="alb-state__icon-img" />
    <p className="alb-state__text">Không có album.</p>
  </div>
);

export default function AlbumList() {
  const { albums, loading, error, refetch, page, setPage, totalPages } = useAlbumList();

  if (loading) {
    return (
      <div className="alb-list-page">
        <div className="alb-section">
          <h1 className="alb-section__title">Albums</h1>
          <div className="alb-grid">
            {Array(6).fill(0).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="alb-list-page">
        <div className="alb-section">
          <h1 className="alb-section__title">Albums</h1>
          <ErrorBlock message={error} onRetry={refetch} />
        </div>
      </div>
    );
  }

  if (!albums?.length) {
    return (
      <div className="alb-list-page">
        <div className="alb-section">
          <h1 className="alb-section__title">Albums</h1>
          <EmptyBlock />
        </div>
      </div>
    );
  }

  return (
    <div className="alb-list-page">
      <div className="alb-section">
        <h1 className="alb-section__title">Albums</h1>
        <div className="alb-grid">
          {albums.map(album => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </div>
        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '16px', marginTop: '32px' }}>
            <button
              type="button"
              className="alb-btn alb-btn--pink"
              style={{ opacity: page <= 1 ? 0.5 : 1, width: 'auto', padding: '10px 20px' }}
              disabled={page <= 1}
              onClick={() => setPage(p => p - 1)}
            >
              Trang trước
            </button>
            <span style={{ color: 'var(--text-light, #cbd5e1)', fontWeight: 500 }}>
              Trang {page} / {totalPages}
            </span>
            <button
              type="button"
              className="alb-btn alb-btn--pink"
              style={{ opacity: page >= totalPages ? 0.5 : 1, width: 'auto', padding: '10px 20px' }}
              disabled={page >= totalPages}
              onClick={() => setPage(p => p + 1)}
            >
              Trang sau
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
