import { NavLink, useNavigate } from 'react-router-dom';

import { logout } from '../services/authApi';
import useAuthStore from '../store/authStore';

function Header() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const refreshToken = useAuthStore((state) => state.refreshToken);
  const clearSession = useAuthStore((state) => state.clearSession);

  async function handleLogout() {
    try {
      await logout(refreshToken);
    } catch {
      // Local session is still cleared when the downstream service is unavailable.
    } finally {
      clearSession();
      navigate('/login');
    }
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <NavLink className="brand" to="/" aria-label="K-Square home">
          <img src="/k-square-mark.svg" alt="" />
          <span>K-Square</span>
        </NavLink>

        <nav className="primary-nav" aria-label="Primary navigation">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/media">Media</NavLink>
          <NavLink to="/search">Search</NavLink>
          <NavLink to="/plans">Plans</NavLink>
          <NavLink to="/subscription">Subscription</NavLink>
        </nav>

        <div className="account-actions">
          {user ? (
            <>
              <span className="user-email" title={user.email}>{user.email}</span>
              <button className="button button-secondary button-small" type="button" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <NavLink className="text-link" to="/login">Log in</NavLink>
              <NavLink className="button button-primary button-small" to="/register">Register</NavLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export default Header;
