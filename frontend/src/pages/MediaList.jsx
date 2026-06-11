import { useCallback, useEffect, useState } from 'react';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import MediaCard from '../components/MediaCard';
import { listMedia } from '../services/mediaApi';

function MediaList() {
  const [filters, setFilters] = useState({ q: '', type: '' });
  const [appliedFilters, setAppliedFilters] = useState({ q: '', type: '' });
  const [result, setResult] = useState({ items: [], pagination: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(await listMedia(appliedFilters));
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, [appliedFilters]);

  useEffect(() => {
    loadMedia();
  }, [loadMedia]);

  function applyFilters(event) {
    event.preventDefault();
    setAppliedFilters(filters);
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Public catalog</p>
          <h1>Media</h1>
        </div>
        {result.pagination && <span>{result.pagination.count} items returned</span>}
      </div>

      <form className="filter-bar" onSubmit={applyFilters}>
        <label className="filter-search">
          <span>Search</span>
          <input
            type="search"
            value={filters.q}
            onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))}
            placeholder="Title or description"
          />
        </label>
        <label>
          <span>Type</span>
          <select
            value={filters.type}
            onChange={(event) => setFilters((current) => ({ ...current, type: event.target.value }))}
          >
            <option value="">All types</option>
            <option value="AUDIO">Audio</option>
            <option value="VIDEO">Video</option>
            <option value="PODCAST">Podcast</option>
          </select>
        </label>
        <button className="button button-primary" type="submit">Apply</button>
      </form>

      {loading && <LoadingState label="Loading media catalog..." />}
      {!loading && error && <ErrorState error={error} onRetry={loadMedia} />}
      {!loading && !error && result.items.length === 0 && (
        <div className="empty-state">
          <h2>No media found</h2>
          <p>Try a different title or media type.</p>
        </div>
      )}
      {!loading && !error && result.items.length > 0 && (
        <div className="media-grid">
          {result.items.map((item) => <MediaCard key={item.id} item={item} />)}
        </div>
      )}
    </div>
  );
}

export default MediaList;
