import { NavLink, useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { performLogout } from '../utils/logout';

function Sidebar() {
  const navigate = useNavigate();
  // Lấy thông tin user đăng nhập thực tế từ authStore hệ thống để xử lý logic ẩn/hiện
  const user = useAuthStore((state) => state.user);

  return (
    <aside className="sidebar">
      {/* Khối Logo K-Square */}
      <div className="sidebar-logo-container">
        <img src="/logo.svg" alt="K-Square" className="sidebar-logo-img" />
        <div className="sidebar-logo">KSQUARE</div>
      </div>

      {/* Danh mục: Điều hướng */}
      <div className="sidebar-section-label">Điều hướng</div>
      <nav className="sidebar-nav" aria-label="Sidebar navigation">
        <NavLink to="/" end className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
          <img src="/home.svg" alt="" className="sidebar-icon" /> Trang chủ
        </NavLink>
        <NavLink to="/discover" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
          <img src="/discover.svg" alt="" className="sidebar-icon" /> Khám phá
        </NavLink>
        <NavLink to="/albums" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
          <img src="/album.svg" alt="" className="sidebar-icon" /> Album
        </NavLink>
        <NavLink to="/artists" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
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
              className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            >
              <img src="/library.svg" alt="" className="sidebar-icon" /> Thư viện
            </NavLink>
            <NavLink 
              to="/library/favorites" 
              className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            >
              <img src="/heart.svg" alt="" className="sidebar-icon" /> Yêu thích
            </NavLink>
            <NavLink 
              to="/library/playlists" 
              className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            >
              <img src="/playlist.svg" alt="" className="sidebar-icon" /> Danh sách của bạn
            </NavLink>
          </nav>
        </>
      )}

      {/* Danh mục: Chung */}
      <div className="sidebar-section-label">Chung</div>
      <nav className="sidebar-nav" aria-label="General navigation">
        <NavLink to="/plans" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
          <img src="/premium.svg" alt="" className="sidebar-icon" /> Xem gói Premium
        </NavLink>
        <a href="#" className="sidebar-nav-item">
          <img src="/setting.svg" alt="" className="sidebar-icon" /> Cài đặt
        </a>
        {/* Nút đăng xuất (logout) chỉ xuất hiện khi user đã đăng nhập */}
        {user && (
          <button type="button" className="sidebar-nav-item logout" onClick={() => performLogout(navigate)}>
            <img src="/logout.svg" alt="" className="sidebar-icon" /> Đăng xuất
          </button>
        )}
      </nav>
    </aside>
  );
}

export default Sidebar;
