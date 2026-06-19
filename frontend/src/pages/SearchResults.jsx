import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import usePlayerStore from '../store/usePlayerStore';
import { listMedia } from '../services/mediaApi';
import { normalizeMediaItem } from '../services/catalogApi';
import '../assets/css/search-results.css';

const getPlaceholderImage = (seed) => {
  return '/album.svg';
};

const FILTER_TYPES = [
  { value: '', label: 'Tất cả' },
  { value: 'AUDIO', label: 'Bài hát' },
  { value: 'VIDEO', label: 'Video' },
];

const SEARCH_CATEGORIES = [
  { value: '', label: 'Tất cả' },
  { value: 'AUDIO', label: 'Bài hát' },
  { value: 'VIDEO', label: 'Video' },
];

function SearchResults() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const playSong = usePlayerStore((state) => state.playSong);

  const queryParam = searchParams.get('q') || '';
  const typeParam = searchParams.get('type') || '';

  const [searchQuery, setSearchQuery] = useState(queryParam);
  const [selectedType, setSelectedType] = useState(typeParam);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState(null);

  // Fetch search results
  const fetchResults = useCallback(async () => {
    if (!queryParam.trim()) {
      setResults([]);
      setPagination(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const filters = {
        q: queryParam,
        type: typeParam || undefined,
        limit: 24,
        offset: 0,
      };
      const data = await listMedia(filters);
      setResults((data.items || []).map(normalizeMediaItem));
      setPagination(data.pagination);
    } catch (err) {
      setError(err?.message || 'Lỗi khi tìm kiếm');
    } finally {
      setLoading(false);
    }
  }, [queryParam, typeParam]);

  // Update URL when filters change
  useEffect(() => {
    const params = new URLSearchParams();
    if (queryParam) params.set('q', queryParam);
    if (typeParam) params.set('type', typeParam);
    setSearchParams(params);
  }, [queryParam, typeParam, setSearchParams]);

  // Fetch results when query or type changes
  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  // Handle search form submission
  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setSearchParams({ q: searchQuery.trim(), type: selectedType });
    }
  };

  // Handle filter type change
  const handleTypeChange = (type) => {
    setSelectedType(type);
    setSearchParams({ q: queryParam, type });
  };

  // Render result card based on type
  const renderResultCard = (item) => {
    const imageUrl = item.image;

    return (
      <div key={item.id} className="search-result-card" onClick={() => navigate(`/media/${item.id}`)}>
        <div className="search-result-image-wrapper">
          <img
            src={imageUrl}
            alt={item.title}
            className="search-result-image"
            loading="lazy"
          />
          <button
            className="search-result-play-btn"
            onClick={(event) => {
              event.stopPropagation();
              playSong(item, results);
            }}
            title={`Phát ${item.title}`}
          >
            <img src="/Play.svg" alt="Phát" />
          </button>
        </div>

        <div className="search-result-info">
          <h3 className="search-result-title">{item.title}</h3>
          <p className="search-result-meta">
            {item.artist || 'Không xác định'}
          </p>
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
  };

  return (
    <div className="search-results-container">
      {/* Search Header */}
      <div className="search-results-header">
        <h1 className="search-results-title">Kết quả tìm kiếm</h1>
        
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

        {/* Filter Buttons */}
        <div className="search-results-filters">
          <span className="filter-label">Lọc theo:</span>
          <div className="filter-buttons">
            {SEARCH_CATEGORIES.map((category) => (
              <button
                key={category.value}
                className={`filter-btn ${selectedType === category.value ? 'active' : ''}`}
                onClick={() => handleTypeChange(category.value)}
              >
                {category.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Results Section */}
      <div className="search-results-content">
        {loading && (
          <div className="search-results-state">
            <div className="loading-spinner"></div>
            <p>Đang tìm kiếm...</p>
          </div>
        )}

        {error && (
          <div className="search-results-state error-state">
            <p className="error-message">⚠️ {error}</p>
            <button className="retry-btn" onClick={() => fetchResults()}>
              Thử lại
            </button>
          </div>
        )}

        {!loading && !error && !queryParam && (
          <div className="search-results-state">
            <p className="empty-message">
              Nhập từ khóa để tìm kiếm bài hát, album hoặc nghệ sĩ
            </p>
          </div>
        )}

        {!loading && !error && queryParam && results.length === 0 && (
          <div className="search-results-state">
            <p className="empty-message">
              Không tìm thấy kết quả cho "<strong>{queryParam}</strong>"
            </p>
          </div>
        )}

        {!loading && !error && results.length > 0 && (
          <>
            <div className="search-results-info">
              <p>
                Tìm thấy <strong>{pagination?.count || results.length}</strong> kết quả
              </p>
            </div>

            <div className="search-results-grid">
              {results.map((item) => renderResultCard(item))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default SearchResults;
