import { NavLink } from 'react-router-dom';

function AdminSidebar() {
  return (
    <aside className="admin-sidebar">
      {/* Logo */}
      <div className="sidebar-brand">
        <div className="brand-logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>
        </div>
        <div className="brand-text">
          <h1>KSQUARE</h1>
          <p>MUSIC WITHOUT LIMITS</p>
        </div>
      </div>

      {/* Menu Links */}
      <nav className="sidebar-nav">
        <NavLink to="/admin/media" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>
          Media Management
        </NavLink>
        
        <NavLink to="/admin/upload" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
          Upload Media
        </NavLink>

        <NavLink to="/admin/lyrics" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="7.5 4.21 12 6.81 16.5 4.21"></polyline><polyline points="7.5 19.79 7.5 14.6 3 12"></polyline><polyline points="21 12 16.5 14.6 16.5 19.79"></polyline><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>
          AI Lyrics Jobs
        </NavLink>
      </nav>

      {/* Mini Player (Mô phỏng ở góc dưới bên trái) */}
      <div className="sidebar-mini-player">
        <button className="play-btn">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
        </button>
        <div className="track-info">
          <span className="track-name">Echoes in the Night</span>
          <span className="track-artist">Luna Wave</span>
        </div>
        <div className="sound-wave">
          <i></i><i></i><i></i><i></i><i></i>
        </div>
      </div>

      <div className="sidebar-footer">
        © 2025 KSQUARE. All rights reserved.
      </div>
    </aside>
  );
}

export default AdminSidebar;