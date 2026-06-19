import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import MediaCard from '../components/MediaCard';
import '../assets/css/home.css';

const USE_MOCK = true;

const MOCK_DATA = {
  '/api/media/popular': [
    { id: 1, title: 'Whatever It Takes', artist: 'Imagine Dragons', isPremium: false, type: 'audio', duration: '3:39', isFavorite: true },
    { id: 2, title: 'Believer',           artist: 'Imagine Dragons', isPremium: true,  type: 'audio', duration: '3:24' },
    { id: 3, title: 'Thunder',            artist: 'Imagine Dragons', isPremium: false, type: 'audio', duration: '3:07' },
    { id: 4, title: 'Demons',             artist: 'Imagine Dragons', isPremium: false, type: 'audio', duration: '2:57' },
  ],
  '/api/media': [
    { id: 11, title: 'New Song 1', artist: 'Artist Name', isPremium: false, type: 'audio', duration: '4:12' },
    { id: 12, title: 'New Song 2', artist: 'Artist Name', isPremium: true,  type: 'video', duration: '3:50' },
    { id: 13, title: 'New Song 3', artist: 'Artist Name', isPremium: false, type: 'audio', duration: '2:45' },
  ],
  '/api/media/recommendations': [
    { id: 51, title: 'Shape Of You',    artist: 'Ed Sheeran',                   isPremium: false, type: 'audio', duration: '3:53' },
    { id: 52, title: 'Blinding Lights', artist: 'The Weeknd',                   isPremium: false, type: 'audio', duration: '3:20' },
    { id: 53, title: 'Stay',            artist: 'The Kid LAROI & Justin Bieber', isPremium: true,  type: 'audio', duration: '2:21' },
  ],
  '/api/media/trending': [
    { id: 101, rank: 1, title: 'Blinding Lights', artist: 'The Weeknd',    duration: '3:20', isPremium: false, type: 'audio' },
    { id: 102, rank: 2, title: 'As It Was',       artist: 'Harry Styles',  duration: '2:37', isPremium: true,  type: 'audio' },
    { id: 103, rank: 3, title: 'Gravy',           artist: 'Stray',         duration: '3:48', isPremium: false, type: 'audio' },
  ],
  '/api/media/artists/popular': [
    { id: 1, name: 'The Weeknd',  title: 'The Weeknd',  artist: 'R&B Artist', type: 'artist' },
    { id: 201, name: 'Eminem',      title: 'Eminem',      artist: 'Rapper',     type: 'artist' },
    { id: 203, name: 'Adele',       title: 'Adele',       artist: 'Pop Artist', type: 'artist' },
    { id: 204, name: 'Lisa Der Key',title: 'Lisa Der Key',artist: 'Vocalist',   type: 'artist' },
  ],
  '/api/media/albums/popular': [
    { id: 1, title: 'Starboy',     artist: 'The Weeknd',     isPremium: false, type: 'album' },
    { id: 402, title: 'Imagine',     artist: 'Imagine Dragons', isPremium: true,  type: 'album' },
    { id: 403, title: 'Sunset Album',artist: 'Sunset',          isPremium: false, type: 'album' },
  ],
};

const useFetchSection = (apiEndpoint) => {
  const [data, setData]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);

  const load = () => {
    setLoading(true);
    setError(null);

    if (USE_MOCK) {
      setTimeout(() => {
        const res = MOCK_DATA[apiEndpoint];
        setData(res ?? []);
        setLoading(false);
      }, 500);
    } else {
      fetch(apiEndpoint, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },
      })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((json) => {
          setData(Array.isArray(json) ? json : json.data ?? []);
          setLoading(false);
        })
        .catch((err) => {
          setError(err.message);
          setLoading(false);
        });
    }
  };

  useEffect(() => { load(); }, [apiEndpoint]);

  return { data, loading, error, refetch: load };
};

const MediaSkeleton = () => (
  <div className="media-card-item skeleton-pulse" style={{ padding: '12px', backgroundColor: '#1e1e1e', borderRadius: '12px' }}>
    <div style={{ width: '100%', aspectRatio: '1', backgroundColor: '#333', borderRadius: '8px', marginBottom: '12px' }} />
    <div style={{ width: '75%', height: '16px', backgroundColor: '#333', borderRadius: '4px', marginBottom: '8px' }} />
    <div style={{ width: '45%', height: '12px', backgroundColor: '#333', borderRadius: '4px' }} />
  </div>
);

const ErrorState = ({ onRetry }) => (
  <div style={{ textAlign: 'center', padding: '30px 10px', color: '#ff4d4f', border: '1px dashed #ff4d4f', borderRadius: '8px', margin: '15px 0' }}>
    <p style={{ margin: 0, fontSize: '14px' }}>Không thể kết nối đến máy chủ.</p>
    <button onClick={onRetry} style={{ marginTop: '10px', padding: '6px 16px', backgroundColor: '#ff4d4f', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Thử lại</button>
  </div>
);

const EmptyState = () => (
  <div style={{ textAlign: 'center', padding: '40px 10px', color: '#777', border: '1px dashed #333', borderRadius: '8px', margin: '15px 0' }}>
    <p style={{ margin: 0 }}>Mục này hiện tại chưa có nội dung.</p>
  </div>
);

const HeroSection = ({ onDiscoverClick }) => (
  <section className="hero-section">
    <div className="hero-background" style={{ backgroundImage: `url('/home.jpg')` }} />
    <div className="hero-overlay" />
    <div className="hero-content">
      <h1 className="hero-title">
        All the <span className="text-pink">Best Songs</span><br />in One Place
      </h1>
      <p className="hero-description">
        Tận hưởng trải nghiệm âm nhạc không giới hạn tuyệt vời nhất ngay trên trình duyệt của bạn với kho bài hát cập nhật liên tục từng giây.
      </p>
      <div className="hero-buttons">
        <button className="btn-discover" onClick={onDiscoverClick}>Khám phá ngay</button>
        <button className="btn-playlist">Tạo danh sách</button>
      </div>
    </div>
  </section>
);

const MediaCardWithGate = ({ media }) => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const { playSong } = usePlayerStore();

  const handlePlay = (e) => {
    e.stopPropagation();
    // Admin có toàn quyền truy cập Premium
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (media.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    playSong(media);
  };

  return <MediaCard media={media} onPlayOverride={handlePlay} />;
};

const MusicGrid = ({ title, apiEndpoint, type, showViewAll = true }) => {
  const { data: songs, loading, error, refetch } = useFetchSection(apiEndpoint);

  const renderContent = () => {
    if (loading) return <div className="music-grid">{Array(4).fill(0).map((_, i) => <MediaSkeleton key={i} />)}</div>;
    if (error)   return <ErrorState onRetry={refetch} />;
    if (!songs?.length) return <EmptyState />;
    return (
      <div className="music-grid">
        {songs.map((media) => <MediaCardWithGate key={media.id} media={media} />)}
      </div>
    );
  };

  const words = title.split(' ');
  const lastWord = words.pop();

  return (
    <section className="music-grid-section">
      <div className="section-header">
        <h2 className="section-title">
          {words.join(' ')} <span className="text-pink">{lastWord}</span>
        </h2>
      </div>
      {renderContent()}
      {showViewAll && !error && songs?.length > 0 && (
        <div className="view-all-container">
          <Link to={`/media/${type}`} className="btn-view-all" style={{ textDecoration: 'none' }}>Xem tất cả</Link>
        </div>
      )}
    </section>
  );
};

const TrendingSection = ({ trendingRef }) => {
  const { data: trendingSongs, loading, error, refetch } = useFetchSection('/api/media/trending');
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();

  const [favMap, setFavMap] = useState({});

  const toggleFav = (e, id) => {
    e.stopPropagation();
    setFavMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handlePlay = (song) => {
    const hasPremiumAccess = user?.isPremium || user?.role === 'ADMIN';
    if (song.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    
    if (currentSong?.id === song.id) {
      setPlaying(!isPlaying);
    } else {
      playSong(song);
    }
  };

  const renderContent = () => {
    if (loading) return <div style={{ color: '#aaa', padding: '20px', textAlign: 'center' }}>Đang tải bảng xếp hạng...</div>;
    if (error)   return <ErrorState onRetry={refetch} />;
    if (!trendingSongs?.length) return <EmptyState />;

    return (
      <div className="table-container">
        <table className="trending-table ad-track-table">
          <thead>
            <tr>
              <th className="ad-th-num">#</th>
              <th className="ad-th-title">Tên bài</th>
              <th>Nghệ sĩ</th>
              <th className="ad-th-duration">Thời lượng</th>
              <th className="ad-th-access">Truy cập</th>
              <th className="ad-th-actions"></th>
            </tr>
          </thead>
          <tbody>
            {trendingSongs.map((song, idx) => {
              const isCurrentTrack = currentSong?.id === song.id;
              return (
                <tr key={song.id} className={`ad-track-row ${isCurrentTrack ? 'ad-track-row--playing' : ''}`}>
                  <td className="ad-track-num">{idx + 1}</td>
                  <td className="ad-track-title-cell">
                    <div className="trending-image-wrapper">
                      <img
                        src={song.image || `https://picsum.photos/50/50?random=${song.id}`}
                        alt={song.title}
                        className="trending-artist-img"
                      />
                      <button className="trending-play-hover-btn" onClick={() => handlePlay(song)}>
                        <img 
                          src={isCurrentTrack && isPlaying ? '/Pause.svg' : '/Play.svg'} 
                          alt={isPlaying ? "Pause" : "Play"} 
                        />
                      </button>
                    </div>
                    <span className="trending-song-title-text ad-track-title">{song.title}</span>
                  </td>
                  <td>{song.artist}</td>
                  <td className="ad-track-duration">{song.duration || '—'}</td>
                  <td className="ad-track-access">
                    <span className={`ad-badge ad-badge--${song.isPremium ? 'premium' : 'free'}`}>
                      {song.isPremium ? 'Premium' : 'Free'}
                    </span>
                  </td>
                  <td className="ad-track-actions">
                    <button
                      onClick={(e) => toggleFav(e, song.id)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center' }}
                      title={favMap[song.id] ? 'Bỏ yêu thích' : 'Yêu thích'}
                    >
                      <img
                        src={favMap[song.id] ? '/hearted.svg' : '/heart.svg'}
                        alt="Favorite"
                        style={{ width: '16px', height: '16px' }}
                      />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <section className="trending-section" ref={trendingRef}>
      <div className="section-header">
        <h2 className="section-title">Bài hát <span className="text-pink">Xu hướng</span></h2>
      </div>
      {renderContent()}
    </section>
  );
};

const ArtistsSection = () => {
  const { data: artists, loading, error, refetch } = useFetchSection('/api/media/artists/popular');
  const navigate = useNavigate();

  const renderContent = () => {
    if (loading) return <div className="artists-grid">{Array(4).fill(0).map((_, i) => <div key={i} style={{ height: '140px', backgroundColor: '#222', borderRadius: '50%' }} />)}</div>;
    if (error)   return <ErrorState onRetry={refetch} />;
    if (!artists?.length) return <EmptyState />;
    return (
      <div className="artists-grid">
        {artists.map((artist) => (
          <div key={artist.id} className="artist-card" onClick={() => navigate(`/artists/${artist.id}`)}>
            <img src={artist.image || `https://picsum.photos/120/120?random=${artist.id}`} alt={artist.name} className="artist-avatar" />
            <h3 className="artist-name">{artist.name}</h3>
          </div>
        ))}
      </div>
    );
  };

  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">Nghệ sĩ <span className="text-pink">Nổi tiếng</span></h2>
      </div>
      {renderContent()}
    </section>
  );
};

const AlbumsSection = () => {
  const { data: albums, loading, error, refetch } = useFetchSection('/api/media/albums/popular');
  const navigate = useNavigate();

  const renderContent = () => {
    if (loading) return <div className="albums-grid">{Array(3).fill(0).map((_, i) => <MediaSkeleton key={i} />)}</div>;
    if (error)   return <ErrorState onRetry={refetch} />;
    if (!albums?.length) return <EmptyState />;
    return (
      <div className="albums-grid">
        {albums.map((album) => (
          <div key={album.id} className="album-card" onClick={() => navigate(`/albums/${album.id}`)}>
            <img src={album.image || `https://picsum.photos/180/180?random=${album.id}`} alt={album.title} className="album-cover" />
            <h3 className="album-title">{album.title}</h3>
            <p className="album-artist">{album.artist}</p>
          </div>
        ))}
      </div>
    );
  };

  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">Album <span className="text-pink">Hàng đầu</span></h2>
      </div>
      {renderContent()}
    </section>
  );
};

const CTASection = () => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  return (
    <section className="cta-section">
      <h2 className="cta-title">Gia nhập nền tảng</h2>
      <p className="cta-description">Đăng ký tài khoản ngay hôm nay để nhận được đầy đủ đặc quyền và trải nghiệm nghe nhạc Premium.</p>
      <button className="cta-button" onClick={() => navigate(user ? '/' : '/register')}>Bắt đầu ngay</button>
    </section>
  );
};

function Home() {
  const trendingSectionRef = useRef(null);

  const scrollToTrending = () => {
    trendingSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <>
      <HeroSection onDiscoverClick={scrollToTrending} />

      <MusicGrid title="Bài Hát Mới Nhất"  apiEndpoint="/api/media"                type="new-releases"   />
      <MusicGrid title="Bài Hát Phổ Biến"  apiEndpoint="/api/media/popular"        type="popular"        />
      <MusicGrid title="Gợi Ý Cho Bạn"     apiEndpoint="/api/media/recommendations" type="recommendations"/>

      <TrendingSection trendingRef={trendingSectionRef} />
      <ArtistsSection />
      <AlbumsSection />

      <CTASection />
    </>
  );
}

export default Home;