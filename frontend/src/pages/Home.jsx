import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { resolveApiUrl } from '../services/apiClient';
import {
  listMedia,
  listPopularMedia,
  listRecommendations,
  listTrendingMedia
} from '../services/mediaApi';
import useAuthStore from '../store/authStore';
import '../assets/css/home.css';

const EMPTY_HOME_DATA = {
  topSongs: [],
  newReleases: [],
  trendingSongs: [],
  artists: [],
  videos: [],
  albums: []
};

const getPlaceholderImage = (seed) => `https://picsum.photos/300/300?random=${seed}`;

function artistLabel(item) {
  if (Array.isArray(item.artists) && item.artists.length) {
    return item.artists.map((artist) => artist.name).filter(Boolean).join(', ');
  }
  return item.artist_names || 'Unknown artist';
}

function coverUrl(item, seed) {
  return resolveApiUrl(item.cover_url) || getPlaceholderImage(seed);
}

function formattedDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

function mapSong(item, index) {
  return {
    id: item.id,
    title: item.title,
    artist: artistLabel(item),
    image: coverUrl(item, item.id || index + 1),
    to: `/media/${item.id}`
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

function HeroSection({ onDiscoverClick }) {
  return (
    <section className="hero-section">
      <div
        className="hero-background"
        style={{ backgroundImage: "url('/home.jpg')" }}
      />
      <div className="hero-overlay" />
      <div className="hero-content">
        <h1 className="hero-title">
          All the <span className="text-pink">Best Songs</span>
          <br />
          in One Place
        </h1>
        <p className="hero-description">
          Stream public songs, videos, albums, and trending tracks from the K-Square catalog.
        </p>
        <div className="hero-buttons">
          <button className="btn-discover" type="button" onClick={onDiscoverClick}>
            Kham pha ngay
          </button>
          <Link className="btn-playlist" to="/media">Mo thu vien</Link>
        </div>
      </div>
    </section>
  );
}

function MusicGrid({ title, songs, showViewAll = true }) {
  if (!songs.length) return null;

  return (
    <section className="music-grid-section">
      <div className="section-header">
        <h2 className="section-title">
          {title.split(' ').slice(0, -1).join(' ')} <span className="text-pink">{title.split(' ').pop()}</span>
        </h2>
      </div>
      <div className="music-grid">
        {songs.map((song) => (
          <Link key={song.id} className="music-card" to={song.to}>
            <img src={song.image} alt={song.title} className="music-card-image" />
            <h3 className="music-card-title">{song.title}</h3>
            <p className="music-card-artist">{song.artist}</p>
          </Link>
        ))}
      </div>
      {showViewAll && (
        <div className="view-all-container">
          <Link className="btn-view-all" to="/media">Xem tat ca</Link>
        </div>
      )}
    </section>
  );
}

function TrendingSection({ trendingRef, songs }) {
  if (!songs.length) return null;

  return (
    <section className="trending-section" ref={trendingRef}>
      <div className="section-header">
        <h2 className="section-title">
          Bai hat <span className="text-pink">Xu huong</span>
        </h2>
      </div>
      <div className="table-container">
        <table className="trending-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Ten bai</th>
              <th>Nghe si</th>
              <th>Diem</th>
              <th>Ngay</th>
            </tr>
          </thead>
          <tbody>
            {songs.map((song) => (
              <tr key={song.rank}>
                <td className="trending-rank">{song.rank}</td>
                <td>
                  <Link className="trending-artist-cell" to={song.to}>
                    <img src={song.image} alt={song.title} className="trending-artist-img" />
                    {song.title}
                  </Link>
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
        <Link className="btn-view-all" to="/media">Xem tat ca</Link>
      </div>
    </section>
  );
}

function ArtistsSection({ artists }) {
  if (!artists.length) return null;

  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Nghe si <span className="text-pink">Noi tieng</span>
        </h2>
      </div>
      <div className="artists-grid">
        {artists.map((artist) => (
          <div key={artist.id} className="artist-card">
            <img src={artist.image} alt={artist.name} className="artist-avatar" />
            <h3 className="artist-name">{artist.name}</h3>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <Link className="btn-view-all" to="/search">Xem tat ca</Link>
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
          Video <span className="text-pink">Am nhac</span>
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
        <Link className="btn-view-all" to="/media">Xem tat ca</Link>
      </div>
    </section>
  );
}

function AlbumsSection({ albums }) {
  if (!albums.length) return null;

  return (
    <section>
      <div className="section-header">
        <h2 className="section-title">
          Album <span className="text-pink">Hang dau</span>
        </h2>
      </div>
      <div className="albums-grid">
        {albums.map((album) => (
          <div key={album.id} className="album-card">
            <img src={album.image} alt={album.title} className="album-cover" />
            <h3 className="album-title">{album.title}</h3>
            <p className="album-artist">{album.artist}</p>
          </div>
        ))}
      </div>
      <div className="view-all-container">
        <Link className="btn-view-all" to="/search">Xem tat ca</Link>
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
      <h2 className="cta-title">Gia nhap nen tang</h2>
      <p className="cta-description">
        Tao tai khoan de nghe nhac, xem goi thanh vien va nhan goi y noi dung ca nhan hoa.
      </p>
      <button className="cta-button" type="button" onClick={handleStartNow}>Bat dau ngay</button>
    </section>
  );
}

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
      {loading && <div className="empty-state"><h2>Loading music catalog...</h2></div>}
      {!loading && error && (
        <div className="empty-state">
          <h2>Could not load music catalog</h2>
          <p>{error.message || 'Please check the backend API gateway.'}</p>
          <button className="btn-view-all" type="button" onClick={loadHomeData}>Retry</button>
        </div>
      )}
      {!loading && !error && !hasContent && (
        <div className="empty-state">
          <h2>No public media yet</h2>
          <p>Create active public media from the backend/admin API to populate this page.</p>
        </div>
      )}
      {!loading && !error && hasContent && (
        <>
          <MusicGrid title="Bai Hat Top Tuan" songs={homeData.topSongs} />
          <MusicGrid title="Bai Hat Phat Hanh Moi" songs={homeData.newReleases} />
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
