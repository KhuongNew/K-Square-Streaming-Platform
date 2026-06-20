import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import { resolveApiUrl } from '../services/apiClient';
import useSearchStore from '../store/searchStore';
import { labelFromEnum } from '../utils/formatters';

function Search() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlQuery = searchParams.get('q')?.trim() || '';
  const query = useSearchStore((state) => state.query);
  const results = useSearchStore((state) => state.results);
  const suggestions = useSearchStore((state) => state.suggestions);
  const pagination = useSearchStore((state) => state.pagination);
  const isLoading = useSearchStore((state) => state.isLoading);
  const isSuggesting = useSearchStore((state) => state.isSuggesting);
  const error = useSearchStore((state) => state.error);
  const setQuery = useSearchStore((state) => state.setQuery);
  const runSearch = useSearchStore((state) => state.search);
  const fetchSuggestions = useSearchStore((state) => state.fetchSuggestions);
  const clearSearch = useSearchStore((state) => state.clearSearch);
  const clearSuggestions = useSearchStore((state) => state.clearSuggestions);

  useEffect(() => {
    if (urlQuery) {
      setQuery(urlQuery);
      runSearch({ q: urlQuery }).catch(() => {});
    } else {
      clearSearch();
    }
  }, [clearSearch, runSearch, setQuery, urlQuery]);

  useEffect(() => {
    if (!query.trim() || query.trim() === urlQuery) {
      clearSuggestions();
      return undefined;
    }

    const timer = window.setTimeout(() => {
      fetchSuggestions({ q: query }).catch(() => {});
    }, 250);

    return () => window.clearTimeout(timer);
  }, [clearSuggestions, fetchSuggestions, query, urlQuery]);

  function submitSearch(event) {
    event.preventDefault();
    const normalized = query.trim();
    clearSuggestions();
    navigate(normalized ? `/search?q=${encodeURIComponent(normalized)}` : '/search');
  }

  function chooseSuggestion(suggestion) {
    clearSuggestions();
    navigate(`/search?q=${encodeURIComponent(suggestion.label)}`);
  }

  return (
    <div className="page search-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Search index</p>
          <h1>Tìm kiếm</h1>
        </div>
        {pagination && <span>{pagination.count} kết quả</span>}
      </div>

      <form className="search-form" onSubmit={submitSearch}>
        <div className="search-input-wrap">
          <label htmlFor="search-query">Từ khóa</label>
          <input
            id="search-query"
            type="search"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onBlur={() => window.setTimeout(clearSuggestions, 150)}
            placeholder="Tên bài hát, nghệ sĩ, album hoặc thể loại"
          />
          {(isSuggesting || suggestions.length > 0) && (
            <div className="suggestion-menu" role="listbox" aria-label="Search suggestions">
              {isSuggesting && <span className="suggestion-status">Đang tìm gợi ý...</span>}
              {!isSuggesting && suggestions.map((suggestion) => (
                <button
                  type="button"
                  role="option"
                  key={`${suggestion.source_type}-${suggestion.source_id}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => chooseSuggestion(suggestion)}
                >
                  <span>{suggestion.label}</span>
                  <small>{labelFromEnum(suggestion.source_type)}</small>
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="button button-primary" type="submit">Tìm kiếm</button>
      </form>

      {!urlQuery && !isLoading && (
        <div className="empty-state search-prompt">
          <div>
            <h2>Tìm trong thư viện</h2>
            <p>Nhập tên bài hát, nghệ sĩ, album hoặc thể loại.</p>
          </div>
        </div>
      )}

      {isLoading && <LoadingState label={`Đang tìm "${urlQuery}"...`} />}
      {!isLoading && error && (
        <ErrorState error={error} onRetry={() => runSearch({ q: urlQuery }).catch(() => {})} />
      )}
      {!isLoading && !error && urlQuery && results.length === 0 && (
        <div className="empty-state">
          <div>
            <h2>Không có kết quả</h2>
            <p>Thử từ khóa khác hoặc kiểm tra media đã được publish chưa.</p>
          </div>
        </div>
      )}
      {!isLoading && !error && results.length > 0 && (
        <div className="search-results">
          {results.map((item) => {
            const content = (
              <>
                {item.cover_url ? (
                  <img className="search-result-cover" src={resolveApiUrl(item.cover_url)} alt="" loading="lazy" />
                ) : (
                  <div className="search-result-cover search-result-fallback" aria-hidden="true">
                    {item.title?.charAt(0)?.toUpperCase() || 'K'}
                  </div>
                )}
                <div className="search-result-content">
                  <div className="tag-row">
                    <span className="tag">{labelFromEnum(item.media_type)}</span>
                    <span className="tag tag-neutral">{labelFromEnum(item.access_tier)}</span>
                  </div>
                  <h2>{item.title}</h2>
                  <p className="search-result-byline">
                    {[item.artist_names, item.album_name].filter(Boolean).join(' • ') || 'Chưa có nghệ sĩ hoặc album'}
                  </p>
                  {item.description && <p className="search-result-description">{item.description}</p>}
                </div>
              </>
            );

            const target = item.source_type === 'MEDIA'
              ? `/media/${item.source_id}`
              : item.source_type === 'ARTIST'
                ? `/artists/${item.source_id}`
                : item.source_type === 'ALBUM'
                  ? `/albums/${item.source_id}`
                  : null;

            return target ? (
              <Link className="search-result" to={target} key={`${item.source_type}-${item.source_id}`}>
                {content}
              </Link>
            ) : (
              <article className="search-result" key={`${item.source_type}-${item.source_id}`}>
                {content}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Search;
