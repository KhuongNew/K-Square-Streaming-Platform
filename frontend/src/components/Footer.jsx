import { Link } from 'react-router-dom';

function Footer() {
  return (
    <footer className="custom-footer">
      <div className="footer-container">
        <div className="footer-col about-col">
          <h3>Giới thiệu</h3>
          <p>
            <span className="brand-highlight">KSQUARE</span> là nền tảng nghe nhạc trực tuyến giúp bạn khám phá bài hát, album, nghệ sĩ và tạo playlist cá nhân.{' '}
            <Link to="/plans" className="premium-link">Xem gói Premium</Link>
          </p>
        </div>

        <div className="footer-col links-col">
          <h3>Khám phá</h3>
          <ul>
            <li><Link to="/">Trang chủ</Link></li>
            <li><Link to="/discover">Khám phá nhạc</Link></li>
            <li><Link to="/home/media/trending">Xu hướng</Link></li>
            <li><Link to="/search">Tìm kiếm</Link></li>
          </ul>
        </div>

        <div className="footer-col links-col">
          <h3>Danh mục</h3>
          <ul>
            <li><Link to="/albums">Album</Link></li>
            <li><Link to="/artists">Nghệ sĩ</Link></li>
            <li><Link to="/library">Thư viện</Link></li>
            <li><Link to="/library/playlists">Playlist</Link></li>
          </ul>
        </div>

        <div className="footer-col links-col">
          <h3>Tài khoản</h3>
          <ul>
            <li><Link to="/profile">Hồ sơ cá nhân</Link></li>
            <li><Link to="/plans">Gói dịch vụ</Link></li>
            <li><Link to="/subscription">Đăng ký của tôi</Link></li>
          </ul>
        </div>

        <div className="footer-col brand-col">
          <div className="footer-brand-lockup">
            <img src="/logo.svg" alt="K-Square" className="footer-brand-logo" />
            <h2 className="footer-brand-title">KSQUARE</h2>
          </div>
          <p className="footer-copyright">© {new Date().getFullYear()} K-Square</p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
