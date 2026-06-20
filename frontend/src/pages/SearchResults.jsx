import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import usePlayerStore from '../store/usePlayerStore';
import { listMedia } from '../services/mediaApi';
import { normalizeMediaItem } from '../services/catalogApi';
import '../assets/css/search-results.css';

const GENRE_OPTIONS = ['Pop', 'Rock', 'Rap', 'Hip-Hop', 'R&B', 'Electronic'];
const EMPTY_FILTERS = { mediaType: '', genre: '', access: '', sort: '' };

// ─── Filter Bar ──────────────────────────────────────────────
function FilterBar({ filters, onApply, onClear, loading }) {
  const [draft, setDraft] = useState(filters);

  useEffect(() => setDraft(filters), [filters]);

  const toggle = (key, value) =>
    setDraft(prev => ({ ...prev, [key]: prev[key] === value ? '' : value }));

  const hasActive = Object.values(draft).some(Boolean);

  return (
    <div className="sr-filter">
      <div className="sr-filter__row">
        {/* Loại */}
        <div className="sr-filter__group">
          <span className="sr-filter__label">Loại</span>
          {['AUDIO', 'VIDEO'].map(t => (
            <button
              key={t}
              className={`sr-chip ${draft.mediaType === t ? 'sr-chip--active' : ''}`}
              onClick={() => toggle('mediaType', t)}
            >
              {t === 'AUDIO' ? 'Audio' : 'Video'}
            </button>
          ))}
        </div>

        {/* Thể loại */}
        <div className="sr-filter__group">
          <span className="sr-filter__label">Thể loại</span>
          <select
            className="sr-select"
            value={draft.genre}
            onChange={e => setDraft(prev => ({ ...prev, genre: e.target.value }))}
          >
            <option value="">Tất cả</option>
            {GENRE_OPTIONS.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>

        {/* Truy cập */}
        <div className="sr-filter__group">
          <span className="sr-filter__label">Truy cập</span>
          {['free', 'premium'].map(a => (
            <button
              key={a}
              className={`sr-chip ${draft.access === a ? 'sr-chip--active' : ''}`}
              onClick={() => toggle('access', a)}
            >
              {a === 'free' ? 'FREE' : 'PREMIUM'}
            </button>
          ))}
        </div>

        {/* Sắp xếp */}
        <div className="sr-filter__group">
          <span className="sr-filter__label">Sắp xếp</span>
          {[
            { value: 'newest',   label: 'Mới nhất' },
            { value: 'popular',  label: 'Phổ biến'  },
            { value: 'trending', label: 'Trending'  },
          ].map(s => (
            <button
              key={s.value}
              className={`sr-chip ${draft.sort === s.value ? 'sr-chip--active' : ''}`}
              onClick={() => toggle('sort', s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="sr-filter__actions">
        <button
          className="sr-btn sr-btn--pink"
          onClick={() => onApply(draft)}
          disabled={loading}
        >
          Áp dụng bộ lọc
        </button>
        {hasActive && (
          <button
            className="sr-btn sr-btn--outline"
            onClick={() => { setDraft(EMPTY_FILTERS); onClear(); }}
          >
            Xóa bộ lọc
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Client-side genre / access / sort ──────────────────────
function applyClientFilters(items, filters) {
  let result = [...items];
  if (filters.genre) {
    result = result.filter(item =>
      String(item.genre || '').toLowerCase().includes(filters.genre.toLowerCase())
    );
  }
  if (filters.access === 'free')    result = result.filter(item => !item.isPremium);
  if (filters.access === 'premium') result = result.filter(item =>  item.isPremium);
  if (filters.sort === 'newest') {
    result = [...result].sort(
      (a, b) => new Date(b.release_date || b.releaseDate || 0) - new Date(a.release_date || a.releaseDate || 0)
    );
  }
  if (filters.sort === 'popular') {
    result = [...result].sort((a, b) => (b.views || 0) - (a.views || 0));
  }
  if (filters.sort === 'trending') {
    result = [...result].sort((a, b) => (b.play_count || b.views || 0) - (a.play_count || a.views || 0));
  }
  return result;
}

// ─── Main Page ───────────────────────────────────────────────
function SearchResults() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const playSong = usePlayerStore((state) => state.playSong);

  const queryParam = searchParams.get('q') || '';

  const [searchQuery, setSearchQuery] = useState(queryParam);

  const [activeFilters, setActiveFilters] = useState({
    ...EMPTY_FILTERS,
    mediaType: searchParams.get('type') || '',
  });

  const [rawResults, setRawResults]   = useState([]);
  const [results, setResults]         = useState([]);
  const [loading, setLoading]         = useState(false);
  const [error, setError]             = useState(null);

  // API fetch — only re-runs when query or mediaType changes
  const fetchResults = useCallback(async () => {
    if (!queryParam.trim()) {
      setRawResults([]);
      setResults([]);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await listMedia({
        q: queryParam,
        type: activeFilters.mediaType || undefined,
        limit: 100,
        offset: 0,
      });
      setRawResults((data.items || []).map(normalizeMediaItem));
    } catch (err) {
      setError(err?.message || 'Lỗi khi tìm kiếm');
    } finally {
      setLoading(false);
    }
  }, [queryParam, activeFilters.mediaType]);

  useEffect(() => { fetchResults(); }, [fetchResults]);

  // Apply client-side filters whenever rawResults or filters change
  useEffect(() => {
    setResults(applyClientFilters(rawResults, activeFilters));
  }, [rawResults, activeFilters]);

  // Handle search form submission
  const handleSearch = (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    const params = new URLSearchParams();
    params.set('q', searchQuery.trim());
    if (activeFilters.mediaType) params.set('type', activeFilters.mediaType);
    setSearchParams(params);
  };

  const handleApplyFilters = (draft) => {
    setActiveFilters(draft);
    const params = new URLSearchParams();
    if (queryParam) params.set('q', queryParam);
    if (draft.mediaType) params.set('type', draft.mediaType);
    setSearchParams(params);
  };

  const handleClearFilters = () => {
    setActiveFilters(EMPTY_FILTERS);
    const params = new URLSearchParams();
    if (queryParam) params.set('q', queryParam);
    setSearchParams(params);
  };

  const renderResultCard = (item) => (
    <div key={item.id} className="search-result-card" onClick={() => navigate(`/media/${item.id}`)}>
      <div className="search-result-image-wrapper">
        <img
          src={item.image}
          alt={item.title}
          className="search-result-image"
          loading="lazy"
        />
        <button
          className="search-result-play-btn"
          onClick={(e) => { e.stopPropagation(); playSong(item, results); }}
          title={`Phát ${item.title}`}
        >
          <img src="/Play.svg" alt="Phát" />
        </button>
      </div>

      <div className="search-result-info">
        <h3 className="search-result-title">{item.title}</h3>
        <p className="search-result-meta">{item.artist || 'Không xác định'}</p>
        {item.album_name && (
          <p className="search-result-album">{item.album_name}</p>
        )}
        <div className="search-result-tags">
          <span className="tag tag-type">
            {item.type === 'AUDIO' ? 'Bài hát' : 'Video'}
          </span>
          <span className={`tag tag-tier ${item.access_tier?.toLowerCase()}`}>
            {item.access_tier === 'FREE' ? 'Miễn phí' : 'Premium'}
          </span>
        </div>
      </div>
    </div>
  );

  const hasActiveFilters = Object.values(activeFilters).some(Boolean);

  return (
    <div className="search-results-container">
      {/* Header */}
      <div className="search-results-header">
        <h1 className="search-results-title">
          Kết quả tìm kiếm
          {queryParam && (
            <span className="search-results-query"> cho "<span className="search-results-query--pink">{queryParam}</span>"</span>
          )}
        </h1>

        <form className="search-results-form" onSubmit={handleSearch}>
          <div className="search-input-wrapper">
            <input
              type="text"
              className="search-results-input"
              placeholder="Tìm kiếm bài hát, album, nghệ sĩ..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button type="submit" className="search-results-submit">
              <img src="/search.svg" alt="Tìm kiếm" />
            </button>
          </div>
        </form>

        {/* Filter Bar */}
        <FilterBar
          filters={activeFilters}
          onApply={handleApplyFilters}
          onClear={handleClearFilters}
          loading={loading}
        />
      </div>

      {/* Results */}
      <div className="search-results-content">
        {loading && (
          <div className="search-results-state">
            <div className="loading-spinner" />
            <p>Đang tìm kiếm...</p>
          </div>
        )}

        {error && (
          <div className="search-results-state error-state">
            <p className="error-message">⚠️ {error}</p>
            <button className="retry-btn" onClick={fetchResults}>Thử lại</button>
          </div>
        )}

        {!loading && !error && !queryParam && (
          <div className="search-results-state">
            <p className="empty-message">Nhập từ khóa để tìm kiếm bài hát, album hoặc nghệ sĩ</p>
          </div>
        )}

        {!loading && !error && queryParam && results.length === 0 && (
          <div className="search-results-state">
            <p className="empty-message">
              Không tìm thấy kết quả{hasActiveFilters ? ' phù hợp với bộ lọc' : ''} cho&nbsp;
              "<strong>{queryParam}</strong>"
            </p>
            {hasActiveFilters && (
              <button className="retry-btn" style={{ marginTop: 12 }} onClick={handleClearFilters}>
                Xóa bộ lọc
              </button>
            )}
          </div>
        )}

        {!loading && !error && results.length > 0 && (
          <>
            <div className="search-results-info">
              <p>Tìm thấy <strong>{results.length}</strong> kết quả{hasActiveFilters ? ' (đã lọc)' : ''}</p>
            </div>
            <div className="search-results-grid">
              {results.map(renderResultCard)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default SearchResults;
