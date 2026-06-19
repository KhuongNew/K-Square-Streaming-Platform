import { NavLink, useNavigate } from 'react-router-dom';
import { logout } from '../services/authApi';
import useAuthStore from '../store/authStore';

const DEFAULT_USER_IMAGE = '/default_user_image.svg';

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
    <header className="header-bar">
      <div className="search-bar">
        <img src="/search.svg" alt="search" className="search-icon" />
        <input type="text" placeholder="Tìm kiếm bài hát, nghệ sĩ, ..." />
      </div>

      <div className="account-actions">
        {user ? (
          /* Giao diện User Card bọc viền hồng khi đăng nhập thành công */
          <div 
            className="user-card-container" 
            onClick={() => navigate('/profile')} 
            style={{ cursor: 'pointer' }} 
            title="Xem hồ sơ cá nhân"
          >
            <div className="user-card-body">
              <img 
                src={DEFAULT_USER_IMAGE} 
                alt="User Vinyl Avatar" 
                className="user-card-avatar"
                onError={(e) => {
                  e.target.src = "https://cdn-icons-png.flaticon.com/512/2698/2698170.png";
                }} 
              />
              <div className="user-card-info">
                <span className="user-card-name" title={user.email}>
                  {user.display_name || user.email?.split('@')[0]}
                </span>
                <span className="user-card-status">
                  {/* Kiểm tra phân quyền ADMIN trước, sau đó dùng toán tử ba ngôi check gói Premium */}
                  {user.role?.includes('ADMIN') 
                    ? 'Admin' 
                    : (user.isPremium ? 'Premium' : 'Free')}
                </span>
              </div>
              
              {/* ĐÃ LƯỢC BỎ NÚT MŨI TÊN ĐĂNG XUẤT TẠI ĐÂY */}
            </div>
          </div>
        ) : (
          /* Giao diện nút bấm khi chưa đăng nhập - Thêm viền hồng cho nút Đăng nhập */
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