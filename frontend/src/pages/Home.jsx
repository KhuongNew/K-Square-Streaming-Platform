import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { resolveApiUrl } from '../services/apiClient';
import {
  listMedia,
  listPopularMedia,
  listRecommendations,
  listTrendingMedia
} from '../services/mediaApi';
import { addMediaToDefaultPlaylist, getFavoriteIds } from '../services/userLibraryApi';
import { listPublicArtists, normalizeArtist, normalizeMediaItem } from '../services/catalogApi';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import { getCached, setCached } from '../utils/pageCache';
import MediaCard from '../components/MediaCard';
import RecommendationNotice from '../components/smartmood/RecommendationNotice';
import SongTable from '../components/SongTable';
import '../assets/css/home.css';
import '../assets/css/song-table.css';

// ─────────────────────────────────────────────
// MOCK DATA (Fallback khi không có backend)
// ─────────────────────────────────────────────
const MOCK_HOME_DATA = {
  topSongs: [
    { id: 1, title: 'Starboy', artists: [{ name: 'The Weeknd' }], cover_url: 'https://picsum.photos/300/300?random=1', access_tier: 'FREE' },
    { id: 2, title: 'Blinding Lights', artists: [{ name: 'The Weeknd' }], cover_url: 'https://picsum.photos/300/300?random=2', access_tier: 'FREE' },
    { id: 3, title: 'Anti-Hero', artists: [{ name: 'Taylor Swift' }], cover_url: 'https://picsum.photos/300/300?random=3', access_tier: 'FREE' },
    { id: 4, title: 'Shape of You', artists: [{ name: 'Ed Sheeran' }], cover_url: 'https://picsum.photos/300/300?random=4', access_tier: 'FREE' },
    { id: 5, title: 'As It Was', artists: [{ name: 'Harry Styles' }], cover_url: 'https://picsum.photos/300/300?random=5', access_tier: 'FREE' },
    { id: 6, title: 'Flowers', artists: [{ name: 'Miley Cyrus' }], cover_url: 'https://picsum.photos/300/300?random=6', access_tier: 'FREE' },
    { id: 7, title: 'Levitating', artists: [{ name: 'Dua Lipa' }], cover_url: 'https://picsum.photos/300/300?random=7', access_tier: 'FREE' },
  ],
  newReleases: [
    { id: 21, title: 'Uptown Funk', artists: [{ name: 'Mark Ronson' }, { name: 'Bruno Mars' }], cover_url: 'https://picsum.photos/300/300?random=21', access_tier: 'FREE', release_date: '2024-01-15' },
    { id: 22, title: 'One Dance', artists: [{ name: 'Drake' }], cover_url: 'https://picsum.photos/300/300?random=22', access_tier: 'FREE', release_date: '2024-01-10' },
    { id: 23, title: 'Cruel Summer', artists: [{ name: 'Taylor Swift' }], cover_url: 'https://picsum.photos/300/300?random=23', access_tier: 'PREMIUM', release_date: '2024-01-05' },
    { id: 24, title: 'Good 4 U', artists: [{ name: 'Olivia Rodrigo' }], cover_url: 'https://picsum.photos/300/300?random=24', access_tier: 'FREE', release_date: '2023-12-28' },
    { id: 25, title: 'Heat Waves', artists: [{ name: 'Glass Animals' }], cover_url: 'https://picsum.photos/300/300?random=25', access_tier: 'FREE', release_date: '2023-12-20' },
  ],
  trendingSongs: [
    { id: 41, title: 'Starboy', artists: [{ name: 'The Weeknd' }], cover_url: 'https://picsum.photos/300/300?random=41', rank: 1, reason: { playbackStarts: 1200 }, release_date: '2024-01-20' },
    { id: 42, title: 'Blinding Lights', artists: [{ name: 'The Weeknd' }], cover_url: 'https://picsum.photos/300/300?random=42', rank: 2, reason: { playbackStarts: 1100 }, release_date: '2024-01-19' },
    { id: 43, title: 'Anti-Hero', artists: [{ name: 'Taylor Swift' }], cover_url: 'https://picsum.photos/300/300?random=43', rank: 3, reason: { playbackStarts: 1050 }, release_date: '2024-01-18' },
    { id: 44, title: 'Flowers', artists: [{ name: 'Miley Cyrus' }], cover_url: 'https://picsum.photos/300/300?random=44', rank: 4, reason: { playbackStarts: 950 }, release_date: '2024-01-17' },
    { id: 45, title: 'Levitating', artists: [{ name: 'Dua Lipa' }], cover_url: 'https://picsum.photos/300/300?random=45', rank: 5, reason: { playbackStarts: 900 }, release_date: '2024-01-16' },
    { id: 46, title: 'As It Was', artists: [{ name: 'Harry Styles' }], cover_url: 'https://picsum.photos/300/300?random=46', rank: 6, reason: { playbackStarts: 850 }, release_date: '2024-01-15' },
  ],
  videos: [
    { id: 61, title: 'Blinding Lights (Official Video)', artists: [{ name: 'The Weeknd' }], cover_url: 'https://picsum.photos/300/300?random=61', media_type: 'VIDEO' },
    { id: 62, title: 'Anti-Hero (Official Music Video)', artists: [{ name: 'Taylor Swift' }], cover_url: 'https://picsum.photos/300/300?random=62', media_type: 'VIDEO' },
    { id: 63, title: 'Flowers (Official Video)', artists: [{ name: 'Miley Cyrus' }], cover_url: 'https://picsum.photos/300/300?random=63', media_type: 'VIDEO' },
  ],
  artists: [
    { id: 101, name: 'The Weeknd', cover_url: 'https://picsum.photos/150/150?random=101' },
    { id: 102, name: 'Taylor Swift', cover_url: 'https://picsum.photos/150/150?random=102' },
    { id: 103, name: 'Ed Sheeran', cover_url: 'https://picsum.photos/150/150?random=103' },
    { id: 104, name: 'Dua Lipa', cover_url: 'https://picsum.photos/150/150?random=104' },
    { id: 105, name: 'Harry Styles', cover_url: 'https://picsum.photos/150/150?random=105' },
    { id: 106, name: 'Miley Cyrus', cover_url: 'https://picsum.photos/150/150?random=106' },
  ],
  albums: [
    { id: 201, album_id: 201, album_title: 'Starboy', artists: [{ name: 'The Weeknd' }], cover_url: 'https://picsum.photos/300/300?random=201' },
    { id: 202, album_id: 202, album_title: 'Reputation', artists: [{ name: 'Taylor Swift' }], cover_url: 'https://picsum.photos/300/300?random=202' },
    { id: 203, album_id: 203, album_title: 'After Hours', artists: [{ name: 'The Weeknd' }], cover_url: 'https://picsum.photos/300/300?random=203' },
    { id: 204, album_id: 204, album_title: 'Lover', artists: [{ name: 'Taylor Swift' }], cover_url: 'https://picsum.photos/300/300?random=204' },
    { id: 205, album_id: 205, album_title: '÷', artists: [{ name: 'Ed Sheeran' }], cover_url: 'https://picsum.photos/300/300?random=205' },
  ]
};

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

function mapSong(item) {
  const normalized = normalizeMediaItem(item);
  return {
    ...normalized,
    image: normalized.image,
    cover: normalized.cover,
    duration: normalized.duration || 180,
    to: `/media/${normalized.id}`,
    rawItem: normalized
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
          <Link className="btn-playlist" to="/library">Mở thư viện</Link>
        </div>
      </div>
    </section>
  );
}

function MusicGrid({ title, songs, showViewAll = true, viewAllTo = '/discover', notice = null, recommendation = null }) {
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
      {notice && <div className="sm-home-notice">{notice}</div>}
      <div className="music-grid">
        {songs.map((song) => (
          <MediaCard
            key={song.id}
            media={song.rawItem || song}
            queue={songs.map((item) => item.rawItem || item)}
            recommendation={recommendation}
          />
        ))}
      </div>
      {showViewAll && (
        <div className="view-all-container">
          <Link className="btn-view-all" to={viewAllTo}>Xem tất cả</Link>
        </div>
      )}
    </section>
  );
}

function TrendingSection({ trendingRef, songs, favoritedIds = [] }) {
  if (!songs.length) return null;

  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((state) => state.user);
  const { currentSong, isPlaying } = usePlayerStore();

  const handleViewDetail = (song) => {
    const targetItem = song.rawItem || song;
    if (targetItem?.id) navigate(`/media/${targetItem.id}`);
  };

  const handleAddToPlaylist = async (song) => {
    if (!user) {
      navigate('/login');
      return;
    }
    const targetItem = song.rawItem || song;
    if (!targetItem?.id) return;
    try {
      await addMediaToDefaultPlaylist(targetItem.id);
      notify(`Đã thêm "${targetItem.title}" vào playlist.`, 'success');
    } catch (error) {
      notify(error?.message || 'Không thêm được vào playlist', 'error');
    }
  };

  return (
    <section className="trending-section" ref={trendingRef}>
      <div className="section-header">
        <h2 className="section-title">
          Bài hát <span className="text-pink">Xu hướng</span>
        </h2>
      </div>

      <SongTable
        songs={songs}
        currentTrackId={currentSong?.id}
        isPlaying={isPlaying}
        initialFavoritedIds={favoritedIds}
        onAddPlaylist={handleAddToPlaylist}
        onViewDetail={handleViewDetail}
        tableClassName="st"
        showArtistColumn={true}
      />

      <div className="view-all-container">
        <Link className="btn-view-all" to="/home/media/trending">Xem tất cả</Link>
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
            <img
              src={artist.avatarUrl || artist.image || '/default_user_image.svg'}
              alt={artist.name}
              className="artist-avatar"
              onError={(event) => { event.currentTarget.src = '/default_user_image.svg'; }}
            />
            <h3 className="artist-name">{artist.name}</h3>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <Link className="btn-view-all" to="/artists">Xem tất cả</Link>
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
        <Link className="btn-view-all" to="/home/media/videos">Xem tất cả</Link>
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
        <Link className="btn-view-all" to="/albums">Xem tất cả</Link>
      </div>
    </section>
  );
}

function CTASection() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);

  const handleStartNow = () => {
    navigate(user ? '/discover' : '/register');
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
  const cacheKey = `home_data_${user?.id || 'guest'}`;
  const cachedInitial = getCached(cacheKey, 120000);
  const [homeData, setHomeData] = useState(() => cachedInitial || EMPTY_HOME_DATA);
  const [recMeta, setRecMeta] = useState(null); // { strategy, overrideReason, targetMood } từ /recommendations
  const [loading, setLoading] = useState(() => !cachedInitial);
  const [error, setError] = useState(null);
  const [useMockData, setUseMockData] = useState(false);
  const [favoritedIds, setFavoritedIds] = useState([]);

  useEffect(() => {
    if (user) {
      getFavoriteIds().then(ids => setFavoritedIds(ids)).catch(() => {});
    } else {
      setFavoritedIds([]);
    }
  }, [user]);

  const loadHomeData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    setUseMockData(false);
    
    try {
      const [popularResult, trendingResult, releasesResult, videoResult, recommendationsResult, artistsResult] = await Promise.allSettled([
        listPopularMedia({ limit: 7, mediaType: 'AUDIO' }),
        listTrendingMedia({ limit: 6, mediaType: 'AUDIO', window: '7d' }),
        listMedia({ limit: 5, type: 'AUDIO' }),
        listMedia({ limit: 3, type: 'VIDEO' }),
        listRecommendations({ limit: 5 }), // khách vẫn gọi được (optionalAuth -> Cold Start)
        listPublicArtists({ limit: 6 })
      ]);

      const popularItems = popularResult.status === 'fulfilled' ? popularResult.value.items || [] : [];
      const trendingItems = trendingResult.status === 'fulfilled' ? trendingResult.value.items || [] : [];
      const releaseItems = releasesResult.status === 'fulfilled' ? releasesResult.value.items || [] : [];
      const videoItems = videoResult.status === 'fulfilled' ? videoResult.value.items || [] : [];
      const recommendationItems = recommendationsResult.status === 'fulfilled' ? recommendationsResult.value.items || [] : [];
      const artistItems = artistsResult.status === 'fulfilled' ? artistsResult.value.items || [] : [];
      
      setRecMeta(recommendationsResult.status === 'fulfilled' && recommendationItems.length
        ? {
          strategy: recommendationsResult.value.strategy,
          overrideReason: recommendationsResult.value.overrideReason,
          targetMood: recommendationsResult.value.targetMood
        }
        : null);

      const catalogItems = [...popularItems, ...trendingItems, ...releaseItems, ...videoItems, ...recommendationItems];

      const nextHomeData = {
        topSongs: (recommendationItems.length ? recommendationItems : popularItems).map(mapSong),
        newReleases: releaseItems.map(mapSong),
        trendingSongs: trendingItems.map(mapTrendingSong),
        artists: artistItems.map(normalizeArtist),
        videos: videoItems.map(mapSong),
        albums: uniqueAlbums(catalogItems)
      };

      const failedCriticalRequests = [popularResult, trendingResult, releasesResult, videoResult]
        .filter((result) => result.status === 'rejected');

      if (failedCriticalRequests.length === 4) {
        throw new Error('Không thể kết nối đến máy chủ');
      }

      setHomeData(nextHomeData);
      setCached(cacheKey, nextHomeData);
    } catch (requestError) {
      if (!silent) {
        setError(requestError.message || 'Network Error');
        // Fallback: Sử dụng mock data
        setHomeData({
          topSongs: MOCK_HOME_DATA.topSongs.map(mapSong),
          newReleases: MOCK_HOME_DATA.newReleases.map(mapSong),
          trendingSongs: MOCK_HOME_DATA.trendingSongs.map(mapTrendingSong),
          artists: MOCK_HOME_DATA.artists,
          videos: MOCK_HOME_DATA.videos.map(mapSong),
          albums: uniqueAlbums(MOCK_HOME_DATA.albums)
        });
        setUseMockData(true);
      }
    } finally {
      setLoading(false);
    }
  }, [cacheKey, user]);

  useEffect(() => {
    const cached = getCached(cacheKey, 120000);
    if (cached) {
      setHomeData(cached);
      setLoading(false);
      loadHomeData({ silent: true });
    } else {
      loadHomeData({ silent: false });
    }
  }, [cacheKey, loadHomeData]);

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
      
      {!loading && error && !useMockData && (
        <div className="empty-state">
          <h2>Không thể kết nối đến máy chủ</h2>
          <p>{error || 'Vui lòng kiểm tra lại kết nối đến Backend API Gateway.'}</p>
          <button className="btn-view-all" type="button" onClick={loadHomeData}>Thử lại</button>
        </div>
      )}
 
      {!loading && !hasContent && !useMockData && (
        <div className="empty-state">
          <h2>Mục này hiện tại chưa có nội dung công khai</h2>
          <p>Tạo các bản ghi media public từ trang Admin để cập nhật trang chủ.</p>
        </div>
      )}

      {!loading && hasContent && (
        <>
          {useMockData && (
            <div className="empty-state home-mock-banner">
              <p>Đang hiển thị dữ liệu mẫu do chưa kết nối được máy chủ. <button type="button" className="btn-view-all" onClick={loadHomeData}>Thử lại</button></p>
            </div>
          )}
          <MusicGrid
            title="Gợi Ý Cho Bạn"
            songs={homeData.topSongs}
            viewAllTo="/home/media/weekly-top"
            notice={recMeta && <RecommendationNotice {...recMeta} />}
            recommendation={recMeta ? { strategy: recMeta.strategy, moodContext: recMeta.targetMood } : null}
          />
          <MusicGrid title="Bài Hát Mới Nhất" songs={homeData.newReleases} viewAllTo="/home/media/new-releases" />
          <TrendingSection trendingRef={trendingSectionRef} songs={homeData.trendingSongs} favoritedIds={favoritedIds} />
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
