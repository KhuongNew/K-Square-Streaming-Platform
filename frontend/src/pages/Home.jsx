import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import '../assets/css/home.css';

// Sample data for music
const WEEKLY_TOP_SONGS = [
  { id: 1, title: 'Whatever It Takes', artist: 'Imagine Dragons' },
  { id: 2, title: 'Believer', artist: 'Imagine Dragons' },
  { id: 3, title: 'Thunder', artist: 'Imagine Dragons' },
  { id: 4, title: 'Demons', artist: 'Imagine Dragons' },
  { id: 5, title: 'Radioactive', artist: 'Imagine Dragons' },
  { id: 6, title: 'Natural', artist: 'Imagine Dragons' },
  { id: 7, title: 'Enemy', artist: 'Imagine Dragons' },
];

const NEW_RELEASES = [
  { id: 1, title: 'New Song 1', artist: 'Artist Name' },
  { id: 2, title: 'New Song 2', artist: 'Artist Name' },
  { id: 3, title: 'New Song 3', artist: 'Artist Name' },
  { id: 4, title: 'New Song 4', artist: 'Artist Name' },
  { id: 5, title: 'New Song 5', artist: 'Artist Name' },
];

const TRENDING_SONGS = [
  { rank: 1, title: 'Blinding Lights', artist: 'The Weeknd', plays: '1.2M', date: 'Oct 10, 2023' },
  { rank: 2, title: 'As It Was', artist: 'Harry Styles', plays: '998K', date: 'Oct 09, 2023' },
  { rank: 3, title: 'Gravy', artist: 'Stray', plays: '850K', date: 'Oct 08, 2023' },
  { rank: 4, title: 'Lights On Me', artist: 'Pattaya', plays: '723K', date: 'Oct 07, 2023' },
  { rank: 5, title: 'Catch Us Night', artist: 'Boston', plays: '650K', date: 'Oct 07, 2023' },
  { rank: 6, title: 'Water', artist: 'Stray', plays: '598K', date: 'Sep 15, 2024' },
];

const ARTISTS = [
  { id: 1, name: 'Eminem' },
  { id: 2, name: 'The Weeknd' },
  { id: 3, name: 'Adele' },
  { id: 4, name: 'Lisa Der Key' },
  { id: 5, name: 'Olivia' },
  { id: 6, name: 'Dua Lipa' },
];

const MUSIC_VIDEOS = [
  { id: 1, title: 'GOSSIP', artist: 'Gossip', duration: '3:45' },
  { id: 2, title: 'Shape Of You', artist: 'Shaper', duration: '3:52' },
  { id: 3, title: 'Someone Like You', artist: 'Like You', duration: '4:01' },
];

const TOP_ALBUMS = [
  { id: 1, title: 'Album 1', artist: 'Artist Name' },
  { id: 2, title: 'Imagine', artist: 'Imagine Dragons' },
  { id: 3, title: 'Sunset Album', artist: 'Sunset' },
  { id: 4, title: 'Dark Vibe', artist: 'Dark Vibes' },
  { id: 5, title: 'Melody Bell', artist: 'Beauty' },
];

const getPlaceholderImage = (seed) => {
  return `https://picsum.photos/300/300?random=${seed}`;
};

/* == LƯU Ý ==
  Các component Sidebar, Header và Footer cũ đã bị xóa khỏi file này 
  vì chúng đã được khai báo ở Layout.jsx để áp dụng cho tất cả các trang.
*/

const HeroSection = ({ onDiscoverClick }) => {
  return (
    <section className="hero-section">
      <div
        className="hero-background"
        style={{
          backgroundImage: `url('/home.jpg')`,
        }}
      />
      <div className="hero-overlay" />
      <div className="hero-content">
        <h1 className="hero-title">
          All the <span className="text-pink">Best Songs</span>
          <br />
          in One Place
        </h1>
        <p className="hero-description">
          Trên trang web của chúng tôi, bạn có thể truy cập một bộ sưu tập tuyệt vời gồm những bài hát phổ biến và mới nhất. Phát trực tuyến các bài hát yêu thích của bạn với chất lượng cao và tận hưởng mà không bị gián đoạn. Dù sở thích nhạc của bạn là gì, chúng tôi đều có đủ cho bạn!
        </p>
        <div className="hero-buttons">
          <button className="btn-discover" onClick={onDiscoverClick}>Khám phá ngay</button>
          <button className="btn-playlist">Tạo danh sách</button>
        </div>
      </div>
    </section>
  );
};

const MusicGrid = ({ title, songs, showViewAll = true }) => {
  return (
    <section className="music-grid-section">
      <div className="section-header">
        <h2 className="section-title">
          {title.split(' ').slice(0, -1).join(' ')} <span className="text-pink">{title.split(' ').pop()}</span>
        </h2>
      </div>
      <div className="music-grid">
        {songs.map((song) => (
          <div key={song.id} className="music-card">
            <img
              src={getPlaceholderImage(song.id)}
              alt={song.title}
              className="music-card-image"
            />
            <h3 className="music-card-title">{song.title}</h3>
            <p className="music-card-artist">{song.artist}</p>
          </div>
        ))}
      </div>
      {showViewAll && (
        <div className="view-all-container">
          <button className="btn-view-all">Xem tất cả</button>
        </div>
      )}
    </section>
  );
};

const TrendingSection = ({ trendingRef }) => {
  return (
    <section className="trending-section" ref={trendingRef}>
      <div className="section-header">
        <h2 className="section-title">
          Bài hát <span className="text-pink">Xu hướng</span>
        </h2>
      </div>
      <div className="table-container">
        <table className="trending-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Tên bài</th>
              <th>Nghệ sĩ</th>
              <th>Lượt phát</th>
              <th>Ngày</th>
            </tr>
          </thead>
          <tbody>
            {TRENDING_SONGS.map((song) => (
              <tr key={song.rank}>
                <td className="trending-rank">{song.rank}</td>
                <td>
                  <div className="trending-artist-cell">
                    <img
                      src={getPlaceholderImage(song.rank)}
                      alt={song.title}
                      className="trending-artist-img"
                    />
                    {song.title}
                  </div>
                </td>
                <td>{song.artist}</td>
                <td>{song.plays}</td>
                <td>{song.date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="view-all-container">
        <button className="btn-view-all">Xem tất cả</button>
      </div>
    </section>
  );
};

const ArtistsSection = () => {
  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Nghệ sĩ <span className="text-pink">Nổi tiếng</span>
        </h2>
      </div>
      <div className="artists-grid">
        {ARTISTS.map((artist) => (
          <div key={artist.id} className="artist-card">
            <img
              src={getPlaceholderImage(artist.id)}
              alt={artist.name}
              className="artist-avatar"
            />
            <h3 className="artist-name">{artist.name}</h3>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <button className="btn-view-all">Xem tất cả</button>
      </div>
    </section>
  );
};

const VideosSection = () => {
  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Video <span className="text-pink">Âm nhạc</span>
        </h2>
      </div>
      <div className="videos-grid">
        {MUSIC_VIDEOS.map((video) => (
          <div key={video.id} className="video-card">
            <img
              src={getPlaceholderImage(video.id + 20)}
              alt={video.title}
              className="video-thumbnail"
            />
            <div className="video-card-content">
              <h3 className="video-title">{video.title}</h3>
              <p className="video-artist">{video.artist}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <button className="btn-view-all">Xem tất cả</button>
      </div>
    </section>
  );
};

const AlbumsSection = () => {
  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Album <span className="text-pink">Hàng đầu</span>
        </h2>
      </div>
      <div className="albums-grid">
        {TOP_ALBUMS.map((album) => (
          <div key={album.id} className="album-card">
            <img
              src={getPlaceholderImage(album.id + 30)}
              alt={album.title}
              className="album-cover"
            />
            <h3 className="album-title">{album.title}</h3>
            <p className="album-artist">{album.artist}</p>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <button className="btn-view-all">Xem tất cả</button>
      </div>
    </section>
  );
};

const CTASection = () => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);

  const handleStartNow = () => {
    if (!user) {
      navigate('/register');
    } else {
      navigate('/discover'); // Nếu đăng nhập rồi thì dẫn tới trang Khám phá
    }
  };

  return (
    <section className="cta-section">
      <h2 className="cta-title">Gia nhập nền tảng</h2>
      <p className="cta-description">
        Bạn có thể là một trong hàng triệu người dùng nền tảng của chúng tôi để nhận tất cả thông tin. Nếu bạn chưa có tài khoản trên trang web của chúng tôi, bạn có thể đăng ký ngay bây giờ.
      </p>
      <button className="cta-button" onClick={handleStartNow}>Bắt đầu ngay</button>
    </section>
  );
};

function Home() {
  const trendingSectionRef = useRef(null);

  const scrollToTrending = () => {
    if (trendingSectionRef.current) {
      trendingSectionRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <>
      <HeroSection onDiscoverClick={scrollToTrending} />
      <MusicGrid title="Bài Hát Top Tuần" songs={WEEKLY_TOP_SONGS} />
      <MusicGrid title="Bài Hát Phát Hành Mới" songs={NEW_RELEASES} />
      <TrendingSection trendingRef={trendingSectionRef} />
      <ArtistsSection />
      <VideosSection />
      <AlbumsSection />
      <CTASection />
    </>
  );
}

export default Home;