import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { listPublicArtists, normalizeArtist } from '../services/catalogApi';
import { getCached, setCached } from '../utils/pageCache';
import { scrollToTop } from '../utils/scroll';
import '../assets/css/artist.css';

const USE_MOCK = false;

const MOCK_ARTISTS = [
  { id: 1, name: 'The Weeknd', avatarUrl: 'https://picsum.photos/150/150?random=11', coverUrl: 'https://picsum.photos/600/300?random=11', bio: 'Canadian singer, songwriter, and record producer.', mediaCount: 145, albumCount: 5 },
  { id: 2, name: 'Taylor Swift', avatarUrl: 'https://picsum.photos/150/150?random=12', coverUrl: 'https://picsum.photos/600/300?random=12', bio: 'American singer-songwriter.', mediaCount: 210, albumCount: 10 }
];

function useArtistList() {
  const [page, setPage] = useState(1);
  const initialCached = getCached(`artists_p_${page}`, 120000);
  const [artists, setArtists] = useState(() => initialCached?.artists || []);
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState(null);
  const [totalPages, setTotalPages] = useState(() => initialCached?.totalPages || 1);

  const load = useCallback(async () => {
    const cacheKey = `artists_p_${page}`;
    const cached = getCached(cacheKey, 120000);
    if (cached) {
      setArtists(cached.artists);
      setTotalPages(cached.totalPages);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const result = await listPublicArtists({ page, limit: 12 });
      const items = (result.items || result.artists || []).map(normalizeArtist);
      const total = result.pagination?.total || result.total || items.length;
      const pages = Math.max(1, Math.ceil(total / 12));
      setArtists(items);
      setTotalPages(pages);
      setCached(cacheKey, { artists: items, totalPages: pages });
    } catch (e) {
      if (!cached) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load, page]);
  const goToPage = useCallback((nextOrUpdater) => {
    setPage((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      return Math.max(1, next);
    });
    scrollToTop('smooth');
  }, []);
  return { artists, loading, error, refetch: load, page, setPage: goToPage, totalPages };
}

function ArtistCard({ artist }) {
  const navigate = useNavigate();

  const handleViewArtist = () => {
    navigate(`/artists/${artist.id}`);
  };

  const handleNavigateSection = (e, hash) => {
    e.stopPropagation();
    navigate(`/artists/${artist.id}${hash}`);
  };

  return (
    <div className="art-card" onClick={handleViewArtist}>
      <div className="art-card__cover-wrapper">
        <img
          src={artist.coverUrl}
          alt={artist.name}
          className="art-card__cover"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/home.jpg';
          }}
        />
      </div>

      <div className="art-card__body">
        <img
          src={artist.avatarUrl}
          alt={artist.name}
          className="art-card__avatar"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/default_user_image.svg';
          }}
        />

        <h3 className="art-card__title" title={artist.name}>{artist.name}</h3>

        <div className="art-card__stats">
          <span>{artist.mediaCount || 0} Bài hát</span>
          <span>•</span>
          <span>{artist.albumCount || 0} Album</span>
        </div>

        <p className="art-card__bio">
          {artist.bio ? (artist.bio.length > 50 ? artist.bio.substring(0, 50) + '...' : artist.bio) : 'Chưa có tiểu sử.'}
        </p>

        <div className="art-card__actions">
          <button
            type="button"
            className="art-btn art-btn--pink"
            onClick={(e) => { e.stopPropagation(); handleViewArtist(); }}
            style={{ width: '100%' }}
          >
            Xem Nghệ sĩ
          </button>
          <div style={{ display: 'flex', gap: '8px', marginTop: '8px', width: '100%' }}>
            <button type="button" className="art-btn art-btn--outline" style={{ flex: 1 }} onClick={(e) => handleNavigateSection(e, '#media')}>Bài hát</button>
            <button type="button" className="art-btn art-btn--outline" style={{ flex: 1 }} onClick={(e) => handleNavigateSection(e, '#albums')}>Album</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const SkeletonCard = () => (
  <div className="art-skeleton">
    <div className="art-skeleton__cover" />
    <div className="art-skeleton__avatar" />
    <div className="art-skeleton__line art-skeleton__line--wide" />
    <div className="art-skeleton__line art-skeleton__line--narrow" />
  </div>
);

const ErrorBlock = ({ message, onRetry }) => (
  <div className="art-state art-state--error">
    <img src="/info.svg" alt="" className="art-state__icon-img" />
    <p className="art-state__text">Lỗi tải dữ liệu: {message}</p>
    <button type="button" className="art-btn art-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

const EmptyBlock = () => (
  <div className="art-state art-state--empty">
    <img src="/artist.svg" alt="" className="art-state__icon-img" />
    <p className="art-state__text">Không có nghệ sĩ nào.</p>
  </div>
);

export default function ArtistList() {
  const { artists, loading, error, refetch, page, setPage, totalPages } = useArtistList();

  return (
    <div className="art-list-page">
      <div className="art-section">
        <h1 className="art-section__title">Khám Phá <span style={{ color: 'var(--primary-pink)' }}>Nghệ Sĩ</span></h1>

        {loading && (
          <div className="art-grid">
            {Array(8).fill(0).map((_, i) => <SkeletonCard key={i} />)}
          </div>
        )}

        {error && !loading && <ErrorBlock message={error} onRetry={refetch} />}

        {!loading && !error && artists.length === 0 && <EmptyBlock />}

        {!loading && !error && artists.length > 0 && (
          <>
            <div className="art-grid">
              {artists.map(artist => (
                <ArtistCard key={artist.id} artist={artist} />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="art-pagination">
                <button
                  type="button"
                  className="art-btn art-btn--outline"
                  disabled={page === 1}
                  onClick={() => setPage(p => p - 1)}
                >
                  Trang trước
                </button>
                <span className="art-pagination__text">Trang {page} / {totalPages}</span>
                <button
                  type="button"
                  className="art-btn art-btn--outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage(p => p + 1)}
                >
                  Trang sau
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
