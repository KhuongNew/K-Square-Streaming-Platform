import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { getCurrentUserEntitlements } from '../services/paymentApi';
import { cacheBustedApiUrl } from '../services/apiClient';
import {
  clearSearchHistory,
  deleteSearchHistoryItem,
  getSearchHistory,
  getSearchSuggestions,
  getTrendingKeywords,
  recordSearchHistory
} from '../services/searchApi';
import { getCached, setCached } from '../utils/pageCache';
import { performLogout } from '../utils/logout';
import '../assets/css/search-enhanced.css';

const DEFAULT_USER_IMAGE = '/default_user_image.svg';
const LOCAL_HISTORY_KEY = 'ksquare_guest_search_history';

function readLocalHistory() {
  try {
    const arr = JSON.parse(window.localStorage.getItem(LOCAL_HISTORY_KEY) || '[]');
    return Array.isArray(arr) ? arr.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveLocalHistory(keyword) {
  const cleaned = String(keyword || '').trim();
  if (!cleaned) return readLocalHistory();
  const next = [
    { id: `local-${Date.now()}`, keyword: cleaned },
    ...readLocalHistory().filter((item) => item.keyword.toLowerCase() !== cleaned.toLowerCase())
  ].slice(0, 8);
  try {
    window.localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const isAdmin = user?.role === 'ADMIN' || user?.roles?.includes('ADMIN');
  const avatarSrc = user?.hasAvatar
    ? cacheBustedApiUrl(user.avatarUrl || '/api/auth/profile/avatar', user.updatedAt || user.id)
    : DEFAULT_USER_IMAGE;

  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [trending, setTrending] = useState(() => getCached('search_trending', 120000) || []);
  const [history, setHistory] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const searchBoxRef = useRef(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setSearchQuery(location.pathname === '/search' ? params.get('q') || '' : '');
  }, [location.pathname, location.search]);

  useEffect(() => {
    let cancelled = false;
    if (!user || isAdmin) return undefined;

    getCurrentUserEntitlements()
      .then((entitlements) => {
        if (cancelled) return;
        const isPremium = Boolean(entitlements?.premium || user.roles?.includes('PREMIUM'));
        if (user.isPremium !== isPremium) {
          setUser({ ...user, isPremium });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isAdmin, setUser, user]);

  // Close dropdown on click outside
  useEffect(() => {
    const onDocMouseDown = (event) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  // Load trending keywords & user search history when dropdown opens
  useEffect(() => {
    if (!dropdownOpen) return undefined;
    let cancelled = false;

    const cachedTrending = getCached('search_trending', 120000);
    if (cachedTrending) {
      setTrending(cachedTrending);
    } else {
      getTrendingKeywords(6)
        .then((items) => {
          if (!cancelled) {
            setCached('search_trending', items);
            setTrending(items);
          }
        })
        .catch(() => {});
    }

    if (user) {
      getSearchHistory(6)
        .then((items) => {
          if (!cancelled) setHistory(items);
        })
        .catch(() => {});
    } else {
      setHistory(readLocalHistory());
    }

    return () => {
      cancelled = true;
    };
  }, [dropdownOpen, user]);

  // Live suggestions while typing
  useEffect(() => {
    const q = searchQuery.trim();
    if (!dropdownOpen || !q) {
      setSuggestions([]);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      getSearchSuggestions({ q, limit: 7 })
        .then((items) => {
          if (!cancelled) setSuggestions(items || []);
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dropdownOpen, searchQuery]);

  function executeSearch(rawTerm) {
    const query = String(rawTerm || '').trim();
    setDropdownOpen(false);
    if (!query) {
      navigate('/search');
      return;
    }
    setSearchQuery(query);
    if (user) {
      recordSearchHistory(query).catch(() => {});
    } else {
      setHistory(saveLocalHistory(query));
      recordSearchHistory(query).catch(() => {});
    }
    navigate(`/search?q=${encodeURIComponent(query)}`);
  }

  function submitSearch(event) {
    event.preventDefault();
    executeSearch(searchQuery);
  }

  async function handleClearHistory(event) {
    event.stopPropagation();
    setHistory([]);
    if (user) {
      clearSearchHistory().catch(() => {});
    } else {
      try {
        window.localStorage.removeItem(LOCAL_HISTORY_KEY);
      } catch {
        // ignore
      }
    }
  }

  async function handleRemoveHistoryItem(event, item) {
    event.stopPropagation();
    setHistory((prev) => prev.filter((x) => x.id !== item.id));
    if (user && typeof item.id === 'number') {
      deleteSearchHistoryItem(item.id).catch(() => {});
    } else {
      const remaining = readLocalHistory().filter((x) => x.keyword !== item.keyword);
      try {
        window.localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(remaining));
      } catch {
        // ignore
      }
    }
  }

  return (
    <header className="header-bar">
      <div className="hdr-search-wrap" ref={searchBoxRef}>
        <form className="search-bar" onSubmit={submitSearch}>
          <img src="/search.svg" alt="search" className="search-icon" />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setDropdownOpen(true)}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              if (!dropdownOpen) setDropdownOpen(true);
            }}
            placeholder="Bạn muốn nghe nhạc gì?"
            autoComplete="off"
          />
        </form>

        {dropdownOpen && (
          <div className="hdr-search-dropdown" role="listbox" aria-label="Gợi ý tìm kiếm">
            {searchQuery.trim() && suggestions.length > 0 ? (
              <div className="hdr-dd-section">
                <div className="hdr-dd-heading">Gợi ý tìm kiếm</div>
                {suggestions.map((sug) => (
                  <button
                    key={`${sug.source_type}-${sug.source_id}-${sug.label}`}
                    type="button"
                    className="hdr-dd-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => executeSearch(sug.label)}
                  >
                    <span className="hdr-dd-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                      </svg>
                    </span>
                    <span className="hdr-dd-label">{sug.label}</span>
                    <span className="hdr-dd-type-tag">
                      {sug.source_type === 'ARTIST' ? 'Nghệ sĩ'
                        : sug.source_type === 'ALBUM' ? 'Album'
                          : sug.source_type === 'PLAYLIST' ? 'Playlist' : 'Bài hát'}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <>
                {trending.length > 0 && (
                  <div className="hdr-dd-section">
                    <div className="hdr-dd-heading">Từ khóa nổi bật</div>
                    {trending.slice(0, 5).map((item) => (
                      <button
                        key={item.keyword}
                        type="button"
                        className="hdr-dd-item"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => executeSearch(item.keyword)}
                      >
                        <span className="hdr-dd-icon hdr-dd-icon--trend" aria-hidden="true">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                            <polyline points="17 6 23 6 23 12" />
                          </svg>
                        </span>
                        <span className="hdr-dd-label">{item.keyword}</span>
                      </button>
                    ))}
                  </div>
                )}

                {history.length > 0 && (
                  <div className="hdr-dd-section">
                    <div className="hdr-dd-heading-row">
                      <span className="hdr-dd-heading">Lịch sử tìm kiếm</span>
                      <button
                        type="button"
                        className="hdr-dd-clear-btn"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={handleClearHistory}
                        title="Xóa toàn bộ lịch sử tìm kiếm"
                        aria-label="Xóa toàn bộ lịch sử tìm kiếm"
                      >
                        <img src="/trash.svg" alt="" />
                      </button>
                    </div>
                    {history.slice(0, 6).map((item) => (
                      <div
                        key={item.id || item.keyword}
                        className="hdr-dd-item hdr-dd-item--history"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => executeSearch(item.keyword)}
                      >
                        <span className="hdr-dd-icon" aria-hidden="true">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="1 4 1 10 7 10" />
                            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                            <polyline points="12 7 12 12 15 14" />
                          </svg>
                        </span>
                        <span className="hdr-dd-label">{item.keyword}</span>
                        <button
                          type="button"
                          className="hdr-dd-remove-btn"
                          onClick={(e) => handleRemoveHistoryItem(e, item)}
                          title="Xóa mục này"
                          aria-label={`Xóa ${item.keyword}`}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="account-actions">
        {user ? (
          <div className="user-card-container">
            <div className="user-card-body">
              <img
                src={avatarSrc}
                alt="User avatar"
                className="user-card-avatar"
                onError={(event) => {
                  event.currentTarget.src = DEFAULT_USER_IMAGE;
                }}
              />
              <button
                type="button"
                className="user-card-info user-card-profile-button"
                onClick={() => navigate('/profile')}
                title="Xem hồ sơ cá nhân"
              >
                <span className="user-card-name" title={user.email}>
                  {user.display_name || user.displayName || user.email?.split('@')[0]}
                </span>
                <span className="user-card-status">
                  {isAdmin ? 'Admin' : user.isPremium ? 'Premium' : 'Free'}
                </span>
              </button>
              <button
                type="button"
                className="user-card-logout-btn"
                onClick={() => performLogout(navigate)}
              >
                Đăng xuất
              </button>
            </div>
          </div>
        ) : (
          <div className="auth-buttons">
            <div className="login-btn-border-wrapper">
              <NavLink className="btn btn-secondary" to="/login">
                Đăng nhập
              </NavLink>
            </div>
            <NavLink className="btn btn-primary" to="/register">
              Đăng ký
            </NavLink>
          </div>
        )}
      </div>
    </header>
  );
}

export default Header;
