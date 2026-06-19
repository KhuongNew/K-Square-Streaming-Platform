import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import AdminSidebar from './AdminSidebar';
import { performLogout } from '../utils/logout';
import '../assets/css/admin.css';

function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const [systemStatus, setSystemStatus] = useState('operational');

  useEffect(() => {
    setSystemStatus('operational');
  }, []);

  if (!accessToken || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  const roles = Array.isArray(user.roles) ? user.roles : user.role ? [user.role] : [];
  const isAdmin = roles.includes('ADMIN') || user.role === 'ADMIN';

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  const displayName = user?.name || user?.email || 'Admin User';
  const userRole = user?.role === 'ADMIN' ? 'Super Administrator' : 'Administrator';
  const userAvatar = user?.avatar
    || `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=ee10b0&color=fff`;

  return (
    <div className="admin-container">
      <AdminSidebar />

      <main className="admin-main">
        <header className="admin-header">
          <div className="admin-header-title">Admin Dashboard</div>

          <div className="admin-header-right">
            <div className="admin-status-indicator">
              <div
                className="admin-status-dot"
                style={{
                  backgroundColor:
                    systemStatus === 'operational' ? '#10b981'
                      : systemStatus === 'degraded' ? '#f59e0b'
                        : '#ef4444',
                }}
              />
              <span>
                {systemStatus === 'operational' ? 'All Systems Operational'
                  : systemStatus === 'degraded' ? 'Some Issues Detected'
                    : 'System Error'}
              </span>
            </div>

            <div className="admin-user-card">
              <img src={userAvatar} alt={displayName} className="admin-user-avatar" />
              <div className="admin-user-info">
                <div className="admin-user-name">{displayName}</div>
                <div className="admin-user-role">{userRole}</div>
              </div>
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={() => performLogout(navigate)}
            >
              Đăng xuất
            </button>
          </div>
        </header>

        <div className="admin-content">
          <Outlet />
        </div>
      </main>

      <style>{`
        @media (max-width: 768px) {
          .admin-mobile-toggle { display: flex !important; }
          .admin-sidebar { box-shadow: 0 0 20px rgba(0,0,0,0.7); }
          .admin-sidebar.mobile-open { left: 0 !important; }
        }
      `}</style>
    </div>
  );
}

export default AdminLayout;
