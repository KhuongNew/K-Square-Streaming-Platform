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
        type="button"
        className="admin-mobile-toggle"
        onClick={() => setMobileOpen(!mobileOpen)}
        aria-label="Mở menu quản trị"
      >
        <img src="/admin/admin-manage-track.svg" alt="" width="18" height="18" />
      </button>

      {/* Sidebar */}
      <aside className={`admin-sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        {/* Logo */}
        <Link to="/admin" className="admin-logo" onClick={handleNavClick}>
          <div className="admin-logo-img">
            <img src="/logo.svg" alt="KSQUARE Logo" />
          </div>
          <div className="admin-logo-text">KSQUARE</div>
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
                <span className="admin-nav-icon"><img src="/admin/admin-dashboard.svg" style={{width:'18px',height:'18px'}} /></span>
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
                <span className="admin-nav-icon"><img src="/admin/admin-artist.svg" style={{width:'18px',height:'18px'}} /></span>
                <span>Artists</span>
              </Link>
              <Link
                to="/admin/albums"
                className={`admin-nav-link ${isActive('/admin/albums') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon"><img src="/admin/admin-album.svg" style={{width:'18px',height:'18px'}} /></span>
                <span>Albums</span>
              </Link>
              <Link
                to="/admin/media"
                className={`admin-nav-link ${isActive('/admin/media') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon"><img src="/admin/admin-manage-track.svg" style={{width:'18px',height:'18px'}} /></span>
                <span>Media Management</span>
              </Link>
            </div>
          </div>

          {/* Upload & Tools Section */}
          <div className="admin-nav-section">
            <div className="admin-nav-section-label">Tools</div>
            <div className="admin-nav-list">
              <Link
                to="/admin/ai-lyrics"
                className={`admin-nav-link ${isActive('/admin/ai-lyrics') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon"><img src="/admin/admin-ai-lyric.svg" alt="" style={{ width: '18px', height: '18px' }} /></span>
                <span>AI Lyrics Jobs</span>
              </Link>
            </div>
          </div>

          {/* Smart Mood Section — Quản trị mô hình .sav, thống kê 4 phân khúc, Bảo trì */}
          <div className="admin-nav-section">
            <div className="admin-nav-section-label">Smart Mood</div>
            <div className="admin-nav-list">
              <Link
                to="/admin/ai-models"
                className={`admin-nav-link ${isActive('/admin/ai-models') ? 'active' : ''}`}
                onClick={handleNavClick}
              >
                <span className="admin-nav-icon"><img src="/admin/admin-ai-model.svg" alt="" style={{ width: '18px', height: '18px' }} /></span>
                <span>AI Models</span>
              </Link>
            </div>
          </div>
        </nav>

        {/* Footer */}
        <div className="admin-sidebar-footer">
          © {new Date().getFullYear()} KSQUARE. All rights reserved.
        </div>
      </aside>
    </>
  );
}

export default AdminSidebar;
