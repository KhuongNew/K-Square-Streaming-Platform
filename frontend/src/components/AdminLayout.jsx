import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import AdminSidebar from './AdminSidebar';
import '../assets/css/admin.css';

/**
 * AdminLayout Component
 * Layout tổng cấu trúc của Admin Dashboard
 * Sử dụng <Outlet /> để render child routes (tương thích React Router v6)
 * Chứa Sidebar bên trái, Header và Content area bên phải
 */
function AdminLayout() {
  const user = useAuthStore((state) => state.user);
  const [systemStatus, setSystemStatus] = useState('operational');

  /**
   * Kiểm tra trạng thái hệ thống (mock)
   * Trong thực tế, gọi API health check endpoint
   */
  useEffect(() => {
    setSystemStatus('operational');
    // Thay bằng API call thực tế:
    // const checkHealth = async () => {
    //   try {
    //     const res = await fetch('/api/health');
    //     setSystemStatus(res.ok ? 'operational' : 'degraded');
    //   } catch {
    //     setSystemStatus('error');
    //   }
    // };
    // checkHealth();
  }, []);

  const displayName = user?.name || user?.email || 'Admin User';
  const userRole    = user?.role === 'ADMIN' ? 'Super Administrator' : 'Administrator';
  const userAvatar  = user?.avatar
    || `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=ee10b0&color=fff`;

  return (
    <div className="admin-container">
      {/* Sidebar */}
      <AdminSidebar />

      {/* Main Area */}
      <main className="admin-main">
        {/* Header */}
        <header className="admin-header">
          <div className="admin-header-title">Admin Dashboard</div>

          <div className="admin-header-right">
            {/* System Status */}
            <div className="admin-status-indicator">
              <div
                className="admin-status-dot"
                style={{
                  backgroundColor:
                    systemStatus === 'operational' ? '#10b981' :
                    systemStatus === 'degraded'    ? '#f59e0b' : '#ef4444',
                }}
              />
              <span>
                {systemStatus === 'operational' ? 'All Systems Operational' :
                 systemStatus === 'degraded'    ? 'Some Issues Detected'    : 'System Error'}
              </span>
            </div>

            {/* User Card */}
            <div className="admin-user-card">
              <img src={userAvatar} alt={displayName} className="admin-user-avatar" />
              <div className="admin-user-info">
                <div className="admin-user-name">{displayName}</div>
                <div className="admin-user-role">{userRole}</div>
              </div>
              <span style={{ marginLeft: '8px', opacity: 0.6 }}>▼</span>
            </div>
          </div>
        </header>

        {/* Page Content — React Router renders child routes here */}
        <div className="admin-content">
          <Outlet />
        </div>
      </main>

      {/* Mobile sidebar overlay styles */}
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