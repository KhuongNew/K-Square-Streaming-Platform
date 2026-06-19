import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import '../assets/css/admin.css';

/**
 * AdminSidebar Component
 * Menu điều hướng chính của hệ thống Admin
 * Hiển thị các liên kết đến các trang admin khác nhau
 * Có trạng thái Active khi người dùng ở trang đó
 */
function AdminSidebar() {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  /**
   * Kiểm tra xem route hiện tại có khớp với một đường dẫn không
   * Hỗ trợ kiểm tra chính xác và partial matching
   */
  const isActive = (path, exact = false) => {
    if (exact) {
      return location.pathname === path;
    }
    return location.pathname.startsWith(path);
  };

  /**
   * Đóng menu mobile khi người dùng click vào một link
   */
  const handleNavClick = () => {
    setMobileOpen(false);
  };

  return (
    <>
      {/* Mobile Menu Toggle Button */}
      <button 
        className="admin-mobile-toggle"
        onClick={() => setMobileOpen(!mobileOpen)}
        style={{
          position: 'fixed',
          top: '16px',
          left: '16px',
          zIndex: '1500',
          display: 'none',
          background: 'var(--primary-pink)',
          border: 'none',
          color: 'white',
          width: '40px',
          height: '40px',
          borderRadius: '6px',
          cursor: 'pointer',
          fontSize: '20px',
        }}
      >
        ☰
      </button>

      {/* Sidebar */}
      <aside className={`admin-sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        {/* Logo */}
        <Link to="/admin" className="admin-logo" onClick={handleNavClick}>
          <div className="admin-logo-img">
            <svg width="32" height="32" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M10 8H18V16H10V8Z" fill="url(#gradient)" />
              <path d="M22 16H30V24H22V16Z" fill="url(#gradient)" />
              <path d="M10 24H18V32H10V24Z" fill="url(#gradient)" />
              <defs>
                <linearGradient id="gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" style={{ stopColor: '#ee10b0', stopOpacity: 1 }} />
                  <stop offset="100%" style={{ stopColor: '#0e9eef', stopOpacity: 1 }} />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="admin-logo-text">KQUARE</div>
        </Link>

        {/* Navigation Sections */}
        <nav>
          {/* Main Section */}
          <div className="admin-nav-section">
            <div className="admin-nav-section-label">Main</div>
            <div className="admin-nav-list">
              <Link
                to="/admin"
                className={`admin-nav-link ${isActive('/admin', true) ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon">📊</span>
                <span>Dashboard</span>
              </Link>
            </div>
          </div>

          {/* Content Management Section */}
          <div className="admin-nav-section">
            <div className="admin-nav-section-label">Content Management</div>
            <div className="admin-nav-list">
              <Link
                to="/admin/artists"
                className={`admin-nav-link ${isActive('/admin/artists') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon">🎤</span>
                <span>Artists</span>
              </Link>
              <Link
                to="/admin/albums"
                className={`admin-nav-link ${isActive('/admin/albums') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon">💿</span>
                <span>Albums</span>
              </Link>
              <Link
                to="/admin/media"
                className={`admin-nav-link ${isActive('/admin/media') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon">🎵</span>
                <span>Media Management</span>
              </Link>
            </div>
          </div>

          {/* Upload & Tools Section */}
          <div className="admin-nav-section">
            <div className="admin-nav-section-label">Tools</div>
            <div className="admin-nav-list">
              <Link
                to="/admin/upload"
                className={`admin-nav-link ${isActive('/admin/upload') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon">☁️</span>
                <span>Upload Media</span>
              </Link>
              <Link
                to="/admin/ai-lyrics"
                className={`admin-nav-link ${isActive('/admin/ai-lyrics') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon">✨</span>
                <span>AI Lyrics Jobs</span>
              </Link>
            </div>
          </div>
        </nav>

        {/* Footer */}
        <div style={{
          marginTop: 'auto',
          paddingTop: '24px',
          borderTop: '1px solid var(--border-color)',
          fontSize: '11px',
          color: 'var(--text-muted)',
          textAlign: 'center',
        }}>
          © 2025 KQUARE. All rights reserved.
        </div>
      </aside>
    </>
  );
}

export default AdminSidebar;
