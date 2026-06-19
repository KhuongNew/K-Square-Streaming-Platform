import { Navigate, Outlet } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import AdminSidebar from './AdminSidebar';
import Forbidden from '../pages/Forbidden';
import '../assets/css/admin.css';

function AdminLayout() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  
  const isAuthenticated = Boolean(accessToken && user);

  // Nếu chưa đăng nhập, bắt buộc đá về trang login
  if (!isAuthenticated || user?.role !== 'ADMIN') {
    return <Navigate to="/" replace />;
  }
  // Nếu đã đăng nhập nhưng không phải admin, hiển thị trang Forbidden
  if (user.role !== 'ADMIN') {
    return <Forbidden />;
  }

  return (
    <div className="admin-layout">
      {/* Sidebar Menu */}
      <AdminSidebar />
      
      {/* Khu vực nội dung chính */}
      <div className="admin-main-wrapper">
        {/* Topbar chung cho Admin */}
        <header className="admin-topbar">
          <div className="topbar-left">
            <button className="menu-toggle-btn">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12h18M3 6h18M3 18h18"/></svg>
            </button>
            <h2 className="topbar-title">KSquare Control Panel</h2>
          </div>
          
          <div className="topbar-right">
            <div className="system-status">
              <span className="status-dot"></span>
              <div className="status-text">
                <span className="st-title">System Status</span>
                <span className="st-desc">All Systems Operational</span>
              </div>
            </div>
            
            <div className="admin-profile">
              <img src="https://i.pravatar.cc/150?img=11" alt="Admin" className="admin-avatar" />
              <div className="admin-info">
                <span className="admin-name">{user?.name || 'Admin User'}</span>
                <span className="admin-role">Super Administrator</span>
              </div>
              <svg className="dropdown-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6"/></svg>
            </div>
          </div>
        </header>

        {/* Nội dung thay đổi theo Route */}
        <main className="admin-content-area">
          <Outlet /> 
        </main>
      </div>
    </div>
  );
}

export default AdminLayout;