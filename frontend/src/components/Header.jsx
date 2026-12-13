import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { getCurrentUserEntitlements } from '../services/paymentApi';
import { cacheBustedApiUrl } from '../services/apiClient';
import { performLogout } from '../utils/logout';

const DEFAULT_USER_IMAGE = '/default_user_image.svg';

function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const isAdmin = user?.role === 'ADMIN' || user?.roles?.includes('ADMIN');
  const avatarSrc = user?.hasAvatar
    ? cacheBustedApiUrl(user.avatarUrl || '/api/auth/profile/avatar', user.updatedAt || Date.now())
    : DEFAULT_USER_IMAGE;
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setSearchQuery(location.pathname === '/search' ? params.get('q') || '' : '');
  }, [location.pathname, location.search]);

  useEffect(() => {
    let cancelled = false;

    if (!user || isAdmin) {
      return undefined;
    }

    getCurrentUserEntitlements()
      .then((entitlements) => {
        if (cancelled) return;
        const isPremium = Boolean(entitlements?.premium);
        if (user.isPremium !== isPremium) {
          setUser({ ...user, isPremium });
        }
      })
      .catch(() => {
        // Payment service may be unavailable in partial local stacks; keep the auth state.
      });

    return () => {
      cancelled = true;
    };
  }, [isAdmin, setUser, user]);

  function submitSearch(event) {
    event.preventDefault();
    const query = searchQuery.trim();
    navigate(query ? `/search?q=${encodeURIComponent(query)}` : '/search');
  }

  return (
    <header className="header-bar">
      <form className="search-bar" onSubmit={submitSearch}>
        <img src="/search.svg" alt="search" className="search-icon" />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Tìm kiếm bài hát, nghệ sĩ, album..."
        />
      </form>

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
                  {user.display_name || user.email?.split('@')[0]}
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
