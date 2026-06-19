import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { resolveApiUrl } from '../services/apiClient';
import {
  listMedia,
  listPopularMedia,
  listRecommendations,
  listTrendingMedia
} from '../services/mediaApi';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import MediaCard from '../components/MediaCard';
import '../assets/css/home.css';

const EMPTY_HOME_DATA = {
  topSongs: [],
  newReleases: [],
  trendingSongs: [],
  artists: [],
  videos: [],
  albums: []
};

const getPlaceholderImage = () => '/album.svg';

function artistLabel(item) {
  if (Array.isArray(item.artists) && item.artists.length) {
    return item.artists.map((artist) => artist.name).filter(Boolean).join(', ');
  }
  return item.artist_names || item.artist || 'Unknown artist';
}

function coverUrl(item, seed) {
  return resolveApiUrl(item.cover_url) || item.image || getPlaceholderImage(seed);
}

function formattedDate(value) {
  if (!value) return 'Không có thông tin';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('vi-VN');
}

function mapSong(item, index) {
  return {
    id: item.id,
    title: item.title,
    artist: artistLabel(item),
    image: coverUrl(item, item.id || index + 1),
    isPremium: item.isPremium || item.access_tier === 'PREMIUM',
    type: item.media_type || item.type || 'AUDIO',
    duration: item.duration || (item.duration_seconds ? `${Math.floor(item.duration_seconds / 60)}:${String(item.duration_seconds % 60).padStart(2, '0')}` : '—'),
    to: `/media/${item.id}`,
    rawItem: item // Giữ lại object gốc phục vụ cho Player Store
  };
}

function mapTrendingSong(item, index) {
  return {
    ...mapSong(item, index),
    rank: item.rank || index + 1,
    plays: item.reason?.playbackStarts ?? item.score ?? 0,
    date: formattedDate(item.reason?.mostRecentInteractionAt || item.release_date)
  };
}

function uniqueArtists(items) {
  const seen = new Set();
  const artists = [];

  for (const item of items) {
    for (const artist of item.artists || []) {
      if (!artist?.name || seen.has(artist.name)) continue;
      seen.add(artist.name);
      artists.push({
        id: artist.id || artist.name,
        name: artist.name,
        image: coverUrl(item, artist.id || artists.length + 1)
      });
      if (artists.length >= 6) return artists;
    }
  }
  return artists;
}

function uniqueAlbums(items) {
  const seen = new Set();
  const albums = [];

  for (const item of items) {
    if (!item.album_id || !item.album_title || seen.has(item.album_id)) continue;
    seen.add(item.album_id);
    albums.push({
      id: item.album_id,
      title: item.album_title,
      artist: artistLabel(item),
      image: coverUrl(item, item.album_id)
    });
    if (albums.length >= 5) return albums;
  }
  return albums;
}

// ==================== COMPONENTS ====================

function HeroSection({ onDiscoverClick }) {
  return (
    <section className="hero-section">
      <div className="hero-background" style={{ backgroundImage: "url('/home.jpg')" }} />
      <div className="hero-overlay" />
      <div className="hero-content">
        <h1 className="hero-title">
          All the <span className="text-pink">Best Songs</span>
          <br />in One Place
        </h1>
        <p className="hero-description">
          Tận hưởng trải nghiệm âm nhạc không giới hạn tuyệt vời nhất ngay trên trình duyệt của bạn với kho bài hát cập nhật liên tục từng giây.
        </p>
        <div className="hero-buttons">
          <button className="btn-discover" type="button" onClick={onDiscoverClick}>
            Khám phá ngay
          </button>
          <Link className="btn-playlist" to="/media">Mở thư viện</Link>
        </div>
      </div>
    </section>
  );
}

function MusicGrid({ title, songs, showViewAll = true }) {
  if (!songs.length) return null;

  const words = title.split(' ');
  const lastWord = words.pop();

  return (
    <section className="music-grid-section">
      <div className="section-header">
        <h2 className="section-title">
          {words.join(' ')} <span className="text-pink">{lastWord}</span>
        </h2>
      </div>
      <div className="music-grid">
        {songs.map((song) => (
          <MediaCard
            key={song.id}
            media={song.rawItem || song}
            queue={songs.map((item) => item.rawItem || item)}
          />
        ))}
      </div>
      {showViewAll && (
        <div className="view-all-container">
          <Link className="btn-view-all" to="/media">Xem tất cả</Link>
        </div>
      )}
    </section>
  );
}

function TrendingSection({ trendingRef, songs }) {
  if (!songs.length) return null;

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
    
    const targetItem = song.rawItem || song;
    if (currentSong?.id === targetItem.id) {
      setPlaying(!isPlaying);
    } else {
      playSong(targetItem, songs.map((item) => item.rawItem || item));
    }
  };

  return (
    <section className="trending-section" ref={trendingRef}>
      <div className="section-header">
        <h2 className="section-title">
          Bài hát <span className="text-pink">Xu hướng</span>
        </h2>
      </div>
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
            {songs.map((song, idx) => {
              const isCurrentTrack = currentSong?.id === song.id;
              return (
                <tr key={song.id} className={`ad-track-row ${isCurrentTrack ? 'ad-track-row--playing' : ''}`}>
                  <td className="ad-track-num">{idx + 1}</td>
                  <td className="ad-track-title-cell">
                    <div className="trending-image-wrapper">
                      <img src={song.image} alt={song.title} className="trending-artist-img" />
                      <button className="trending-play-hover-btn" type="button" onClick={() => handlePlay(song)}>
                        <img 
                          src={isCurrentTrack && isPlaying ? '/Pause.svg' : '/Play.svg'} 
                          alt={isCurrentTrack && isPlaying ? "Pause" : "Play"} 
                        />
                      </button>
                    </div>
                    <span className="trending-song-title-text ad-track-title">
                      <Link to={song.to}>{song.title}</Link>
                    </span>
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
                      type="button"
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
      <div className="view-all-container">
        <Link className="btn-view-all" to="/media">Xem tất cả</Link>
      </div>
    </section>
  );
}

function ArtistsSection({ artists }) {
  if (!artists.length) return null;
  const navigate = useNavigate();

  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Nghệ sĩ <span className="text-pink">Nổi tiếng</span>
        </h2>
      </div>
      <div className="artists-grid">
        {artists.map((artist) => (
          <div key={artist.id} className="artist-card" onClick={() => navigate(`/artists/${artist.id}`)} style={{ cursor: 'pointer' }}>
            <img src={artist.image} alt={artist.name} className="artist-avatar" />
            <h3 className="artist-name">{artist.name}</h3>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <Link className="btn-view-all" to="/search">Xem tất cả</Link>
      </div>
    </section>
  );
}

function VideosSection({ videos }) {
  if (!videos.length) return null;

  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Video <span className="text-pink">Âm nhạc</span>
        </h2>
      </div>
      <div className="videos-grid">
        {videos.map((video) => (
          <Link key={video.id} className="video-card" to={video.to}>
            <img src={video.image} alt={video.title} className="video-thumbnail" />
            <div className="video-card-content">
              <h3 className="video-title">{video.title}</h3>
              <p className="video-artist">{video.artist}</p>
            </div>
          </Link>
        ))}
      </div>
      <div className="view-all-container">
        <Link className="btn-view-all" to="/media">Xem tất cả</Link>
      </div>
    </section>
  );
}

function AlbumsSection({ albums }) {
  if (!albums.length) return null;
  const navigate = useNavigate();

  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Album <span className="text-pink">Hàng đầu</span>
        </h2>
      </div>
      <div className="albums-grid">
        {albums.map((album) => (
          <div key={album.id} className="album-card" onClick={() => navigate(`/albums/${album.id}`)} style={{ cursor: 'pointer' }}>
            <img src={album.image} alt={album.title} className="album-cover" />
            <h3 className="album-title">{album.title}</h3>
            <p className="album-artist">{album.artist}</p>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <Link className="btn-view-all" to="/search">Xem tất cả</Link>
      </div>
    </section>
  );
}

function CTASection() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);

  const handleStartNow = () => {
    navigate(user ? '/media' : '/register');
  };

  return (
    <section className="cta-section">
      <h2 className="cta-title">Gia nhập nền tảng</h2>
      <p className="cta-description">
        Tạo tài khoản để nghe nhạc, xem gói thành viên và nhận gợi ý nội dung cá nhân hóa.
      </p>
      <button className="cta-button" type="button" onClick={handleStartNow}>Bắt đầu ngay</button>
    </section>
  );
}

// ==================== MAIN PAGE ====================

function Home() {
  const trendingSectionRef = useRef(null);
  const user = useAuthStore((state) => state.user);
  const [homeData, setHomeData] = useState(EMPTY_HOME_DATA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadHomeData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [popularResult, trendingResult, releasesResult, videoResult, recommendationsResult] = await Promise.allSettled([
        listPopularMedia({ limit: 7, mediaType: 'AUDIO' }),
        listTrendingMedia({ limit: 6, mediaType: 'AUDIO', window: '7d' }),
        listMedia({ limit: 5, type: 'AUDIO' }),
        listMedia({ limit: 3, type: 'VIDEO' }),
        user ? listRecommendations({ limit: 5 }) : Promise.resolve({ items: [] })
      ]);

      const popularItems = popularResult.status === 'fulfilled' ? popularResult.value.items || [] : [];
      const trendingItems = trendingResult.status === 'fulfilled' ? trendingResult.value.items || [] : [];
      const releaseItems = releasesResult.status === 'fulfilled' ? releasesResult.value.items || [] : [];
      const videoItems = videoResult.status === 'fulfilled' ? videoResult.value.items || [] : [];
      const recommendationItems = recommendationsResult.status === 'fulfilled' ? recommendationsResult.value.items || [] : [];
      
      const catalogItems = [...popularItems, ...trendingItems, ...releaseItems, ...videoItems, ...recommendationItems];

      setHomeData({
        topSongs: (recommendationItems.length ? recommendationItems : popularItems).map(mapSong),
        newReleases: releaseItems.map(mapSong),
        trendingSongs: trendingItems.map(mapTrendingSong),
        artists: uniqueArtists(catalogItems),
        videos: videoItems.map(mapSong),
        albums: uniqueAlbums(catalogItems)
      });

      const failedCriticalRequests = [popularResult, trendingResult, releasesResult, videoResult]
        .filter((result) => result.status === 'rejected');

      if (failedCriticalRequests.length === 4) {
        throw failedCriticalRequests[0].reason;
      }
    } catch (requestError) {
      setError(requestError);
      setHomeData(EMPTY_HOME_DATA);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadHomeData();
  }, [loadHomeData]);

  const hasContent = useMemo(
    () => Object.values(homeData).some((items) => items.length > 0),
    [homeData]
  );

  const scrollToTrending = () => {
    trendingSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <>
      <HeroSection onDiscoverClick={scrollToTrending} />
      
      {loading && (
        <div className="empty-state">
          <h2>Đang tải danh mục âm nhạc...</h2>
        </div>
      )}
      
      {!loading && error && (
        <div className="empty-state">
          <h2>Không thể kết nối đến máy chủ</h2>
          <p>{error.message || 'Vui lòng kiểm tra lại kết nối đến Backend API Gateway.'}</p>
          <button className="btn-view-all" type="button" onClick={loadHomeData}>Thử lại</button>
        </div>
      )}
 
      {!loading && !error && !hasContent && (
        <div className="empty-state">
          <h2>Mục này hiện tại chưa có nội dung công khai</h2>
          <p>Tạo các bản ghi media public từ trang Admin để cập nhật trang chủ.</p>
        </div>
      )}

      {!loading && !error && hasContent && (
        <>
          <MusicGrid title="Gợi Ý Cho Bạn" songs={homeData.topSongs} />
          <MusicGrid title="Bài Hát Mới Nhất" songs={homeData.newReleases} />
          <TrendingSection trendingRef={trendingSectionRef} songs={homeData.trendingSongs} />
          <ArtistsSection artists={homeData.artists} />
          <VideosSection videos={homeData.videos} />
          <AlbumsSection albums={homeData.albums} />
        </>
      )}
      <CTASection />
    </>
  );
}

export default Home;
