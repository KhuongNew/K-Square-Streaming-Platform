import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import MediaCard from '../components/MediaCard';
import {
  listPublicArtists,
  listPublicMedia,
  normalizeArtist,
  normalizeMediaItem
} from '../services/catalogApi';
import SmartMoodPanel from '../components/smartmood/SmartMoodPanel';
import '../assets/css/Discover.css';

const PAGE_SIZE = 10;
const GENRE_OPTIONS = ['Pop', 'Rock', 'Rap', 'Hip-Hop', 'R&B', 'Electronic'];

function useDiscover(filters, page) {
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listPublicMedia({
        type: filters.mediaType ? filters.mediaType.toUpperCase() : undefined,
        limit: 100,
        offset: 0
      });
      let items = (result.items || []).map(normalizeMediaItem);
      if (filters.genre) {
        items = items.filter((item) => String(item.genre || '').toLowerCase().includes(filters.genre.toLowerCase()));
      }
      if (filters.access === 'free') items = items.filter((item) => !item.isPremium);
      if (filters.access === 'premium') items = items.filter((item) => item.isPremium);
      if (filters.sort === 'newest') {
        items = [...items].sort((a, b) => new Date(b.release_date || b.releaseDate || 0) - new Date(a.release_date || a.releaseDate || 0));
      }
      if (filters.sort === 'popular') {
        items = [...items].sort((a, b) => (b.views || 0) - (a.views || 0));
      }
      if (filters.sort === 'trending') {
        items = [...items].sort((a, b) => (b.play_count || b.views || 0) - (a.play_count || a.views || 0));
      }
      const start = (page - 1) * PAGE_SIZE;
      setData(items.slice(start, start + PAGE_SIZE));
      setTotal(items.length);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => { load(); }, [load]);

  return { data, total, loading, error, refetch: load };
}

const GENRE_CARDS = [
  { label: 'Rap Tracks', genre: 'Rap', color: '#8f2920' },
  { label: 'Pop Tracks', genre: 'Pop', color: '#18538a' },
  { label: 'Rock Tracks', genre: 'Rock', color: '#3b3d48' },
  { label: 'Electronic', genre: 'Electronic', color: '#4d3627' },
  { label: 'R&B / Soul', genre: 'R&B', color: '#22523d' },
  { label: 'Hip-Hop', genre: 'Hip-Hop', color: '#582f70' },
];

const SkeletonCard = () => (
  <div className="dc-skeleton">
    <div className="dc-skeleton-img" />
    <div className="dc-skeleton-line dc-skeleton-line--wide" />
    <div className="dc-skeleton-line dc-skeleton-line--narrow" />
  </div>
);

const ErrorBlock = ({ message, onRetry }) => (
  <div className="dc-state dc-state--error">
    <img src="/info.svg" alt="" className="dc-state__icon-img" />
    <p className="dc-state__text">Lỗi tải dữ liệu: {message}</p>
    <button type="button" className="dc-btn dc-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

const EmptyBlock = ({ hasFilters, onClear }) => (
  <div className="dc-state dc-state--empty">
    <img src="/discover.svg" alt="" className="dc-state__icon-img" />
    <p className="dc-state__text">Không có kết quả phù hợp.</p>
    {hasFilters && (
      <button type="button" className="dc-btn dc-btn--outline" onClick={onClear}>Xóa bộ lọc</button>
    )}
  </div>
);

const EMPTY_FILTERS = { mediaType: '', genre: '', access: '', sort: '' };

function FilterBar({ filters, onApply, onClear, loading }) {
  const [draft, setDraft] = useState(filters);

  useEffect(() => setDraft(filters), [filters]);

  const set = (key, value) =>
    setDraft(prev => ({ ...prev, [key]: prev[key] === value ? '' : value }));

  const hasActive = Object.values(draft).some(Boolean);

  return (
    <div className="dc-filter">
      <div className="dc-filter__row">
        <div className="dc-filter__group">
          <span className="dc-filter__label">Loại</span>
          {['audio', 'video'].map(t => (
            <button
              type="button"
              key={t}
              className={`dc-chip ${draft.mediaType === t ? 'dc-chip--active' : ''}`}
              onClick={() => set('mediaType', t)}
            >
              {t === 'audio' ? 'Audio' : 'Video'}
            </button>
          ))}
        </div>

        <div className="dc-filter__group">
          <label htmlFor="discover-genre" className="dc-filter__label">Thể loại</label>
          <select
            id="discover-genre"
            className="dc-select"
            value={draft.genre}
            onChange={e => setDraft(prev => ({ ...prev, genre: e.target.value }))}
          >
            <option value="">Tất cả</option>
            {GENRE_OPTIONS.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>

        <div className="dc-filter__group">
          <span className="dc-filter__label">Truy cập</span>
          {['free', 'premium'].map(a => (
            <button
              type="button"
              key={a}
              className={`dc-chip ${draft.access === a ? 'dc-chip--active' : ''}`}
              onClick={() => set('access', a)}
            >
              {a === 'free' ? 'FREE' : 'PREMIUM'}
            </button>
          ))}
        </div>

        <div className="dc-filter__group">
          <span className="dc-filter__label">Sắp xếp</span>
          {[
            { value: 'newest', label: 'Mới nhất' },
            { value: 'popular', label: 'Phổ biến' },
            { value: 'trending', label: 'Trending' },
          ].map(s => (
            <button
              type="button"
              key={s.value}
              className={`dc-chip ${draft.sort === s.value ? 'dc-chip--active' : ''}`}
              onClick={() => set('sort', s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="dc-filter__actions">
        <button
          type="button"
          className="dc-btn dc-btn--pink"
          onClick={() => onApply(draft)}
          disabled={loading}
        >
          Áp dụng bộ lọc
        </button>
        {hasActive && (
          <button
            type="button"
            className="dc-btn dc-btn--outline"
            onClick={() => { setDraft(EMPTY_FILTERS); onClear(); }}
          >
            Xóa bộ lọc
          </button>
        )}
      </div>
    </div>
  );
}

function MediaGridSection({ filters, page, onPageChange, onClearFilters }) {
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const { playSong } = usePlayerStore();
  const { data, total, loading, error, refetch } = useDiscover(filters, page);

  const handlePlay = useCallback((e, media) => {
    e.stopPropagation();
    if (media.isPremium && !user?.isPremium && user?.role !== 'ADMIN') { navigate('/plans'); return; }
    playSong(media, data);
  }, [data, user, navigate, playSong]);

  const hasFilters = Object.values(filters).some(Boolean);

  if (loading) {
    return (
      <div className="dc-grid">
        {Array(PAGE_SIZE).fill(0).map((_, i) => <SkeletonCard key={i} />)}
      </div>
    );
  }
  if (error) return <ErrorBlock message={error} onRetry={refetch} />;
  if (!data?.length) return <EmptyBlock hasFilters={hasFilters} onClear={onClearFilters} />;

  const computed = Math.ceil(total / PAGE_SIZE);

  return (
    <>
      <p className="dc-results-count">{total} kết quả</p>
      <div className="dc-grid">
        {data.map(media => (
          <MediaCard key={media.id} media={media} onPlayOverride={handlePlay} queue={data} />
        ))}
      </div>

      {computed > 1 && (
        <div className="dc-pagination">
          <button
            type="button"
            className="dc-page-btn"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Trang trước"
          >
            ‹
          </button>

          {Array.from({ length: computed }, (_, i) => i + 1).map(p => (
            <button
              type="button"
              key={p}
              className={`dc-page-btn ${p === page ? 'dc-page-btn--active' : ''}`}
              onClick={() => onPageChange(p)}
            >
              {p}
            </button>
          ))}

          <button
            type="button"
            className="dc-page-btn"
            disabled={page >= computed}
            onClick={() => onPageChange(page + 1)}
            aria-label="Trang sau"
          >
            ›
          </button>
        </div>
      )}
    </>
  );
}

function GenreSection({ onGenreClick }) {
  return (
    <section className="dc-section">
      <div className="dc-section__header">
        <h2 className="dc-section__title">Thể loại <span className="dc-pink">Âm nhạc</span></h2>
      </div>
      <div className="dc-genre-grid">
        {GENRE_CARDS.map(g => (
          <button
            type="button"
            key={g.genre}
            className="dc-genre-card dc-genre-card--flat"
            style={{ '--genre-color': g.color }}
            onClick={() => onGenreClick(g.genre)}
          >
            <span className="dc-genre-card__tag">{g.genre}</span>
            <span className="dc-genre-card__label">{g.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function ArtistsSection() {
  const navigate = useNavigate();
  const [artists, setArtists] = useState([]);

  useEffect(() => {
    listPublicArtists({ limit: 6, offset: 0 })
      .then((result) => setArtists((result.items || []).map(normalizeArtist)))
      .catch(() => setArtists([]));
  }, []);

  if (!artists.length) return null;

  return (
    <section className="dc-section">
      <div className="dc-section__header">
        <h2 className="dc-section__title">Nghệ sĩ <span className="dc-pink">Nổi tiếng</span></h2>
      </div>
      <div className="dc-artists-grid">
        {artists.map(a => (
          <button type="button" key={a.id} className="dc-artist-card" onClick={() => navigate(`/artists/${a.id}`)}>
            <img
              src={a.avatarUrl}
              alt={a.name}
              className="dc-artist-card__avatar"
              onError={(event) => {
                event.currentTarget.onerror = null;
                event.currentTarget.src = '/default_user_image.svg';
              }}
            />
            <span className="dc-artist-card__name" title={a.name}>{a.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export default function Discover() {
  const [activeFilters, setActiveFilters] = useState(EMPTY_FILTERS);
  const [pendingFilters, setPendingFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);

  const handleApply = (draft) => {
    setActiveFilters(draft);
    setPage(1);
  };

  const handleClear = () => {
    setActiveFilters(EMPTY_FILTERS);
    setPendingFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const handleGenreClick = (genre) => {
    const next = { ...EMPTY_FILTERS, genre };
    setActiveFilters(next);
    setPendingFilters(next);
    setPage(1);
    document.getElementById('dc-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePageChange = (p) => {
    setPage(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="dc-page">
      <SmartMoodPanel />
      <GenreSection onGenreClick={handleGenreClick} />
      <ArtistsSection />

      <section className="dc-section" id="dc-results">
        <div className="dc-section__header">
          <h2 className="dc-section__title">Khám phá <span className="dc-pink">Âm nhạc</span></h2>
        </div>

        <FilterBar
          filters={pendingFilters}
          onApply={handleApply}
          onClear={handleClear}
          loading={false}
        />

        <MediaGridSection
          filters={activeFilters}
          page={page}
          onPageChange={handlePageChange}
          onClearFilters={handleClear}
        />
      </section>
    </div>
  );
}
