import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { performLogout } from '../utils/logout';

function Sidebar({ hasPlayer = false }) {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeMobile = () => setMobileOpen(false);

  return (
    <>
      <button
        type="button"
        className="sidebar-mobile-toggle"
        onClick={() => setMobileOpen((open) => !open)}
        aria-label={mobileOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
        aria-expanded={mobileOpen}
      >
        <img src="/library.svg" alt="" className="sidebar-icon" />
      </button>

      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={closeMobile}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${mobileOpen ? 'active' : ''} ${hasPlayer ? 'has-player' : ''}`}>
        <div className="sidebar-logo-container">
          <img src="/logo.svg" alt="K-Square" className="sidebar-logo-img" />
          <div className="sidebar-logo">KSQUARE</div>
        </div>

        <div className="sidebar-section-label">Điều hướng</div>
        <nav className="sidebar-nav" aria-label="Sidebar navigation">
          <NavLink to="/" end onClick={closeMobile} className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
            <img src="/home.svg" alt="" className="sidebar-icon" /> Trang chủ
          </NavLink>
          <NavLink to="/discover" onClick={closeMobile} className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
            <img src="/discover.svg" alt="" className="sidebar-icon" /> Khám phá
          </NavLink>
          <NavLink to="/albums" onClick={closeMobile} className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
            <img src="/album.svg" alt="" className="sidebar-icon" /> Album
          </NavLink>
          <NavLink to="/artists" onClick={closeMobile} className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
            <img src="/artist.svg" alt="" className="sidebar-icon" /> Nghệ sĩ
          </NavLink>
        </nav>

        {user && (
          <>
            <div className="sidebar-section-label">Danh sách phát</div>
            <nav className="sidebar-nav" aria-label="Playlist navigation">
              <NavLink
                to="/library"
                end
                onClick={closeMobile}
                className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
              >
                <img src="/library.svg" alt="" className="sidebar-icon" /> Thư viện
              </NavLink>
              <NavLink
                to="/library/favorites"
                onClick={closeMobile}
                className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
              >
                <img src="/heart.svg" alt="" className="sidebar-icon" /> Yêu thích
              </NavLink>
              <NavLink
                to="/library/playlists"
                onClick={closeMobile}
                className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
              >
                <img src="/playlist.svg" alt="" className="sidebar-icon" /> Danh sách của bạn
              </NavLink>
            </nav>
          </>
        )}

        <div className="sidebar-section-label">Chung</div>
        <nav className="sidebar-nav" aria-label="General navigation">
          <NavLink to="/plans" onClick={closeMobile} className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
            <img src="/premium.svg" alt="" className="sidebar-icon" /> Xem gói Premium
          </NavLink>
          <NavLink to="/profile" onClick={closeMobile} className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
            <img src="/artist.svg" alt="" className="sidebar-icon" /> Hồ sơ
          </NavLink>
          <NavLink to="/settings" onClick={closeMobile} className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
            <img src="/setting.svg" alt="" className="sidebar-icon" /> Cài đặt
          </NavLink>
          {user && (
            <button
              type="button"
              className="sidebar-nav-item logout"
              onClick={() => {
                closeMobile();
                performLogout(navigate);
              }}
            >
              <img src="/logout.svg" alt="" className="sidebar-icon" /> Đăng xuất
            </button>
          )}
        </nav>
      </aside>
    </>
  );
}

export default Sidebar;
