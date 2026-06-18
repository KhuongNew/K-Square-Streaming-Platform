import { Outlet } from 'react-router-dom';
import Header from './Header';
import Sidebar from './Sidebar';
import Footer from './Footer';

function Layout() {
  return (
    <div className="home-container">
      {/* 1. Sidebar cố định chạy dọc phía bên trái */}
      <Sidebar />
      
      {/* 2. Toàn bộ khoang nội dung dịch chuyển bên phải sidebar */}
      <div className="main-content">
        {/* Header mới dùng chung tích hợp User Card */}
        <Header />
        
        {/* Vùng hiển thị động của từng trang con (Home, Search, Plans,...) */}
        <div className="page-view-wrapper" style={{ minHeight: 'calc(100vh - 280px)' }}>
          <Outlet />
        </div>
        
        {/* Footer mới dùng chung lượn sóng đặt cố định dưới đáy */}
        <Footer />
      </div>
    </div>
  );
}

export default Layout;