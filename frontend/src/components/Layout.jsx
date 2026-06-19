import { Outlet } from 'react-router-dom';
import Header from './Header';
import Sidebar from './Sidebar';
import Footer from './Footer';
import MusicPlayer from './MusicPlayer'; // 1. Import component MusicPlayer của bạn
import usePlayerStore from '../store/usePlayerStore'; // 2. Import store để lắng nghe trạng thái bài hát

function Layout() {
  // 3. Lấy thông tin bài hát hiện tại từ store toàn cục
  const currentSong = usePlayerStore((state) => state.currentSong);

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

      {/* 4. Thanh Music Player đặt ở tầng cao nhất của Layout.
        Chỉ hiển thị khi `currentSong` có dữ liệu (khi người dùng bấm nút Play ở bất cứ đâu).
        Bằng cách này, MusicPlayer nằm ngoài Outlet nên chuyển trang KHÔNG bao giờ bị reset trạng thái!
      */}
      {currentSong && <MusicPlayer />}
    </div>
  );
}

export default Layout;