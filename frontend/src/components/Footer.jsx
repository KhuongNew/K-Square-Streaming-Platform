import { Link } from 'react-router-dom';

function Footer() {
  return (
    <footer className="custom-footer">
      {/* Khối nền lượn sóng đen đồng bộ phía trên đỉnh theo thiết kế figma */}
      <div className="footer-wave-top"></div>
      
      <div className="footer-container">
        {/* Cột About */}
        <div className="footer-col about-col">
          <h3>About</h3>
          <p>
            <span className="brand-highlight">KSQUARE</span> is a one of the most famous music player website's in the world. in this website you can listen and download songs for free. also of you want no limitation you can buy our <a href="/plans" className="premium-link">premium pass's.</a>
          </p>
        </div>

        {/* Cột Melodies */}
        <div className="footer-col links-col">
          <h3>Melodies</h3>
          <ul>
            <li><a href="#">Songs</a></li>
            <li><a href="#">Radio</a></li>
            <li><a href="#">Podcast</a></li>
          </ul>
        </div>

        {/* Cột Access */}
        <div className="footer-col links-col">
          <h3>Access</h3>
          <ul>
            <li><Link to="/discover">Explor</Link></li>
            <li><Link to="/artists">Artists</Link></li>
            <li><Link to="/library/playlists">Playlists</Link></li>
            <li><Link to="/media">Albums</Link></li>
            <li><a href="#">Trending</a></li>
          </ul>
        </div>

        {/* Cột Contact */}
        <div className="footer-col links-col">
          <h3>Contact</h3>
          <ul>
            <li><a href="#">About</a></li>
            <li><a href="#">Policy</a></li>
            <li><a href="#">Social Media</a></li>
            <li><a href="#">Soppurt</a></li>
          </ul>
        </div>

        {/* Cột Brand & Socials */}
        <div className="footer-col brand-col">
          <h2 className="footer-brand-title">KSQUARE</h2>
          <div className="footer-social-icons">
            <a href="#" className="social-icon" aria-label="Facebook">
              <i className="fab fa-facebook-f"></i>
            </a>
            <a href="#" className="social-icon" aria-label="Instagram">
              <i className="fab fa-instagram"></i>
            </a>
            <a href="#" className="social-icon" aria-label="Twitter">
              <i className="fab fa-twitter"></i>
            </a>
            <a href="#" className="social-icon" aria-label="Hotline">
              <i className="fas fa-phone-alt"></i>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default Footer;