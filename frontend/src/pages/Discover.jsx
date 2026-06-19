import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import MediaCard from '../components/MediaCard';
import {
  listPublicArtists,
  listPublicMedia,
  normalizeArtist,
  normalizeMediaItem
} from '../services/catalogApi';
import '../assets/css/Discover.css';

// ─────────────────────────────────────────────
// ⚙️  ĐẶT true → dùng mock, false → gọi API thật
// ─────────────────────────────────────────────
const PAGE_SIZE = 10;

// ─────────────────────────────────────────────
// MOCK DATA
// ─────────────────────────────────────────────
const ALL_MOCK_MEDIA = [
  { id: 1,  title: 'Shape Of You',      artist: 'Ed Sheeran',        type: 'audio', genre: 'Pop',     isPremium: false, duration: '3:53', views: '5M' },
  { id: 2,  title: 'Blinding Lights',   artist: 'The Weeknd',        type: 'audio', genre: 'Pop',     isPremium: false, duration: '3:20', views: '8M' },
  { id: 3,  title: 'Gossip',            artist: 'Måneskin',          type: 'video', genre: 'Rock',    isPremium: false, duration: '3:10', views: '4.6M' },
  { id: 4,  title: 'Shake It Off',      artist: 'Taylor Swift',      type: 'video', genre: 'Pop',     isPremium: false, duration: '3:39', views: '4.2M' },
  { id: 5,  title: 'Rap God',           artist: 'Eminem',            type: 'audio', genre: 'Rap',     isPremium: true,  duration: '6:04', views: '3M'  },
  { id: 6,  title: 'Hotline Bling',     artist: 'Drake',             type: 'audio', genre: 'Hip-Hop', isPremium: true,  duration: '4:17', views: '2.9M' },
  { id: 7,  title: 'Someone Like You',  artist: 'Adele',             type: 'video', genre: 'Pop',     isPremium: false, duration: '4:45', views: '3M'  },
  { id: 8,  title: 'New Rules',         artist: 'Dua Lipa',          type: 'video', genre: 'Pop',     isPremium: false, duration: '3:29', views: '3.7M' },
  { id: 9,  title: 'Waka Waka',         artist: 'Shakira',           type: 'video', genre: 'Pop',     isPremium: false, duration: '3:34', views: '3.5M' },
  { id: 10, title: 'Believer',          artist: 'Imagine Dragons',   type: 'audio', genre: 'Rock',    isPremium: true,  duration: '3:24', views: '6M'  },
  { id: 11, title: 'Thunder',           artist: 'Imagine Dragons',   type: 'audio', genre: 'Rock',    isPremium: false, duration: '3:07', views: '4M'  },
  { id: 12, title: 'Stay',              artist: 'The Kid LAROI',     type: 'audio', genre: 'Pop',     isPremium: false, duration: '2:21', views: '7M'  },
  { id: 13, title: 'As It Was',         artist: 'Harry Styles',      type: 'audio', genre: 'Pop',     isPremium: true,  duration: '2:37', views: '9M'  },
  { id: 14, title: 'We Don\'t Care',    artist: 'Kyanu & Dj Gulum',  type: 'audio', genre: 'Electronic', isPremium: false, duration: '3:12', views: '1.2M' },
  { id: 15, title: 'Demons',            artist: 'Imagine Dragons',   type: 'audio', genre: 'Rock',    isPremium: false, duration: '2:57', views: '5M'  },
  { id: 16, title: 'Roar',              artist: 'Katy Perry',        type: 'video', genre: 'Pop',     isPremium: false, duration: '3:44', views: '4.6M' },
  { id: 17, title: 'Time',              artist: 'Luciano',           type: 'audio', genre: 'R&B',     isPremium: true,  duration: '4:02', views: '900K' },
  { id: 18, title: 'Who I Am',          artist: 'Alan Walker & Elias', type: 'audio', genre: 'Electronic', isPremium: false, duration: '3:28', views: '2.1M' },
  { id: 19, title: 'Anti-Hero',         artist: 'Taylor Swift',      type: 'audio', genre: 'Pop',     isPremium: false, duration: '3:20', views: '11M' },
  { id: 20, title: 'Flowers',           artist: 'Miley Cyrus',       type: 'audio', genre: 'Pop',     isPremium: false, duration: '3:20', views: '8M'  },
  { id: 21, title: 'Kill Bill',         artist: 'SZA',               type: 'audio', genre: 'R&B',     isPremium: true,  duration: '2:33', views: '5M'  },
  { id: 22, title: 'Creepin\'',         artist: 'Metro Boomin',      type: 'audio', genre: 'Hip-Hop', isPremium: true,  duration: '4:07', views: '3.2M' },
];

const GENRE_OPTIONS = ['Pop', 'Rock', 'Rap', 'Hip-Hop', 'R&B', 'Electronic'];

// ─────────────────────────────────────────────
// MOCK FETCH
// ─────────────────────────────────────────────
function applyMockFilters(filters) {
  let result = [...ALL_MOCK_MEDIA];
  if (filters.mediaType)  result = result.filter(m => m.type    === filters.mediaType);
  if (filters.genre)      result = result.filter(m => m.genre   === filters.genre);
  if (filters.access === 'free')    result = result.filter(m => !m.isPremium);
  if (filters.access === 'premium') result = result.filter(m =>  m.isPremium);
  if (filters.sort === 'newest')    result = [...result].reverse();
  if (filters.sort === 'popular')   result = [...result].sort((a, b) => parseFloat(b.views) - parseFloat(a.views));
  if (filters.sort === 'trending')  result = [...result].sort((a, b) => b.id - a.id);
  return result;
}

// ─────────────────────────────────────────────
// HOOKS
// ─────────────────────────────────────────────
function useDiscover(filters, page) {
  const [data,    setData]    = useState([]);
  const [total,   setTotal]   = useState(0);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState(null);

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

// ─────────────────────────────────────────────
// GENRE CARD SECTION
// ─────────────────────────────────────────────
const GENRE_CARDS = [
  { label: 'Rap Tracks',     genre: 'Rap',         color: '#c0392b' },
  { label: 'Pop Tracks',     genre: 'Pop',         color: '#1a6db5' },
  { label: 'Rock Tracks',    genre: 'Rock',        color: '#555'    },
  { label: 'Classic Tracks', genre: 'Electronic',  color: '#5a3e2b' },
  { label: 'R&B / Soul',     genre: 'R&B',         color: '#2d6a4f' },
  { label: 'Hip-Hop',        genre: 'Hip-Hop',     color: '#6d3a8a' },
];

// ─────────────────────────────────────────────
// ARTISTS SECTION DATA
// ─────────────────────────────────────────────
const POPULAR_ARTISTS = [
  { id: 201, name: 'Eminem' },
  { id: 202, name: 'The Weeknd' },
  { id: 203, name: 'Adele' },
  { id: 204, name: 'Lana Del Ray' },
  { id: 205, name: 'Harry Styles' },
  { id: 206, name: 'Billie Eilish' },
];

// ─────────────────────────────────────────────
// UI HELPERS
// ─────────────────────────────────────────────
const SkeletonCard = () => (
  <div className="dc-skeleton">
    <div className="dc-skeleton-img" />
    <div className="dc-skeleton-line dc-skeleton-line--wide" />
    <div className="dc-skeleton-line dc-skeleton-line--narrow" />
  </div>
);

const ErrorBlock = ({ message, onRetry }) => (
  <div className="dc-state dc-state--error">
    <span className="dc-state__icon">⚠</span>
    <p className="dc-state__text">Lỗi tải dữ liệu: {message}</p>
    <button className="dc-btn dc-btn--pink" onClick={onRetry}>Thử lại</button>
  </div>
);

const EmptyBlock = ({ hasFilters, onClear }) => (
  <div className="dc-state dc-state--empty">
    <span className="dc-state__icon">🎵</span>
    <p className="dc-state__text">Không có kết quả phù hợp.</p>
    {hasFilters && (
      <button className="dc-btn dc-btn--outline" onClick={onClear}>Xóa bộ lọc</button>
    )}
  </div>
);

// ─────────────────────────────────────────────
// FILTER BAR
// ─────────────────────────────────────────────
const EMPTY_FILTERS = { mediaType: '', genre: '', access: '', sort: '' };

function FilterBar({ filters, onChange, onApply, onClear, loading }) {
  const [draft, setDraft] = useState(filters);

  // Sync nếu parent reset
  useEffect(() => setDraft(filters), [filters]);

  const set = (key, value) =>
    setDraft(prev => ({ ...prev, [key]: prev[key] === value ? '' : value }));

  const hasActive = Object.values(draft).some(Boolean);

  return (
    <div className="dc-filter">
      <div className="dc-filter__row">
        {/* Media type */}
        <div className="dc-filter__group">
          <span className="dc-filter__label">Loại</span>
          {['audio', 'video'].map(t => (
            <button
              key={t}
              className={`dc-chip ${draft.mediaType === t ? 'dc-chip--active' : ''}`}
              onClick={() => set('mediaType', t)}
            >
              {t === 'audio' ? 'Audio' : 'Video'}
            </button>
          ))}
        </div>

        {/* Genre */}
        <div className="dc-filter__group">
          <span className="dc-filter__label">Thể loại</span>
          <select
            className="dc-select"
            value={draft.genre}
            onChange={e => setDraft(prev => ({ ...prev, genre: e.target.value }))}
          >
            <option value="">Tất cả</option>
            {GENRE_OPTIONS.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>

        {/* Access */}
        <div className="dc-filter__group">
          <span className="dc-filter__label">Truy cập</span>
          {['free', 'premium'].map(a => (
            <button
              key={a}
              className={`dc-chip ${draft.access === a ? 'dc-chip--active' : ''}`}
              onClick={() => set('access', a)}
            >
              {a === 'free' ? 'FREE' : 'PREMIUM'}
            </button>
          ))}
        </div>

        {/* Sort */}
        <div className="dc-filter__group">
          <span className="dc-filter__label">Sắp xếp</span>
          {[
            { value: 'newest',  label: 'Mới nhất' },
            { value: 'popular', label: 'Phổ biến'  },
            { value: 'trending',label: 'Trending'  },
          ].map(s => (
            <button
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
          className="dc-btn dc-btn--pink"
          onClick={() => onApply(draft)}
          disabled={loading}
        >
          Áp dụng bộ lọc
        </button>
        {hasActive && (
          <button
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

// ─────────────────────────────────────────────
// MEDIA GRID SECTION
// ─────────────────────────────────────────────
function MediaGridSection({ filters, page, onPageChange, totalPages }) {
  const navigate   = useNavigate();
  const user       = useAuthStore(s => s.user);
  const { playSong } = usePlayerStore();
  const { data, total, loading, error, refetch } = useDiscover(filters, page);

  const handlePlay = useCallback((e, media) => {
    e.stopPropagation();
    if (media.isPremium && !user?.isPremium) { navigate('/plans'); return; }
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
  if (error)          return <ErrorBlock message={error} onRetry={refetch} />;
  if (!data?.length)  return <EmptyBlock hasFilters={hasFilters} onClear={() => onPageChange(1)} />;

  const computed = Math.ceil(total / PAGE_SIZE);

  return (
    <>
      <p className="dc-results-count">{total} kết quả</p>
      <div className="dc-grid">
        {data.map(media => (
          <MediaCard key={media.id} media={media} onPlayOverride={handlePlay} queue={data} />
        ))}
      </div>

      {/* Pagination */}
      {computed > 1 && (
        <div className="dc-pagination">
          <button
            className="dc-page-btn"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >‹</button>

          {Array.from({ length: computed }, (_, i) => i + 1).map(p => (
            <button
              key={p}
              className={`dc-page-btn ${p === page ? 'dc-page-btn--active' : ''}`}
              onClick={() => onPageChange(p)}
            >{p}</button>
          ))}

          <button
            className="dc-page-btn"
            disabled={page >= computed}
            onClick={() => onPageChange(page + 1)}
          >›</button>
        </div>
      )}
    </>
  );
}

// ─────────────────────────────────────────────
// GENRE CARDS SECTION
// ─────────────────────────────────────────────
function GenreSection({ onGenreClick }) {
  return (
    <section className="dc-section">
      <div className="dc-section__header">
        <h2 className="dc-section__title">Music <span className="dc-pink">Genres</span></h2>
        <Link to="/media/genres" className="dc-view-all">
          <span className="dc-view-all__plus">+</span> View All
        </Link>
      </div>
      <div className="dc-genre-grid">
        {GENRE_CARDS.map(g => (
          <button
            key={g.genre}
            className="dc-genre-card"
            style={{ '--genre-color': g.color }}
            onClick={() => onGenreClick(g.genre)}
          >
            <img
              src={`https://picsum.photos/300/180?random=${g.genre}`}
              alt={g.label}
              className="dc-genre-card__img"
            />
            <div className="dc-genre-card__overlay" />
            <span className="dc-genre-card__label">{g.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────
// POPULAR ARTISTS SECTION
// ─────────────────────────────────────────────
function ArtistsSection() {
  const navigate = useNavigate();
  const [artists, setArtists] = useState([]);

  useEffect(() => {
    listPublicArtists({ limit: 6, offset: 0 })
      .then((result) => setArtists((result.items || []).map(normalizeArtist)))
      .catch(() => setArtists([]));
  }, []);

  return (
    <section className="dc-section">
      <div className="dc-section__header">
        <h2 className="dc-section__title">Popular <span className="dc-pink">Artists</span></h2>
        <Link to="/media/artists" className="dc-view-all">
          <span className="dc-view-all__plus">+</span> View All
        </Link>
      </div>
      <div className="dc-artists-grid">
        {artists.map(a => (
          <button key={a.id} className="dc-artist-card" onClick={() => navigate(`/artists/${a.id}`)}>
            <img
              src={a.avatarUrl}
              alt={a.name}
              className="dc-artist-card__avatar"
              onError={(event) => {
                event.currentTarget.onerror = null;
                event.currentTarget.src = '/default_user_image.svg';
              }}
            />
            <span className="dc-artist-card__name">{a.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────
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
    // Scroll đến phần kết quả
    document.getElementById('dc-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePageChange = (p) => {
    setPage(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="dc-page">
      {/* ── Genre Cards ── */}
      <GenreSection onGenreClick={handleGenreClick} />

      {/* ── Popular Artists ── */}
      <ArtistsSection />

      {/* ── Filter + Results ── */}
      <section className="dc-section" id="dc-results">
        <div className="dc-section__header">
          <h2 className="dc-section__title">Khám phá <span className="dc-pink">Âm nhạc</span></h2>
        </div>

        <FilterBar
          filters={pendingFilters}
          onChange={setPendingFilters}
          onApply={handleApply}
          onClear={handleClear}
          loading={false}
        />

        <MediaGridSection
          filters={activeFilters}
          page={page}
          onPageChange={handlePageChange}
        />
      </section>
    </div>
  );
}
