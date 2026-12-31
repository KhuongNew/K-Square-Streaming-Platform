import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import { useToast } from '../components/ToastProvider';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { resolveApiUrl } from '../services/apiClient';
import { getPublicAlbumTracks, normalizeMediaItem } from '../services/catalogApi';
import {
  getTrendingKeywords,
  recordSearchHistory,
  searchMedia
} from '../services/searchApi';
import '../assets/css/search-enhanced.css';

const TABS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'MEDIA', label: 'Bài hát' },
  { id: 'PLAYLIST', label: 'Playlist' },
  { id: 'ARTIST', label: 'Nghệ sĩ' },
  { id: 'ALBUM', label: 'Album' }
];

function Search() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [searchParams] = useSearchParams();
  const urlQuery = searchParams.get('q')?.trim() || '';

  const user = useAuthStore((s) => s.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();
  const hasPremium = Boolean(user?.isPremium || user?.role === 'ADMIN');

  const [activeTab, setActiveTab] = useState('all');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [trending, setTrending] = useState([]);

  useEffect(() => {
    setActiveTab('all');
    if (!urlQuery) {
      setResults([]);
      setError(null);
      getTrendingKeywords(8).then(setTrending).catch(() => {});
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    searchMedia({ q: urlQuery, types: 'MEDIA,ARTIST,ALBUM,PLAYLIST', limit: 60 })
      .then((data) => {
        if (!cancelled) setResults(data?.items || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [urlQuery]);

  const grouped = useMemo(() => {
    const songs = [];
    const artists = [];
    const albums = [];
    const playlists = [];
    for (const item of results) {
      const t = item.source_type || item.entityType;
      if (t === 'ARTIST') artists.push(item);
      else if (t === 'ALBUM') albums.push(item);
      else if (t === 'PLAYLIST') playlists.push(item);
      else songs.push(item);
    }
    return { songs, artists, albums, playlists };
  }, [results]);

  function handlePlaySongResult(item, songPool) {
    const normalized = normalizeMediaItem({
      ...item,
      id: item.source_id,
      media_type: item.media_type || 'AUDIO',
      artist_names: item.artist_names,
      access_tier: item.access_tier,
      cover_url: item.cover_url
    });
    if (normalized.isPremium && !hasPremium) {
      navigate('/plans');
      return;
    }
    if (String(currentSong?.id) === String(normalized.id)) {
      setPlaying(!isPlaying);
      return;
    }
    const queue = songPool
      .map((s) => normalizeMediaItem({
        ...s,
        id: s.source_id,
        media_type: s.media_type || 'AUDIO',
        artist_names: s.artist_names,
        access_tier: s.access_tier,
        cover_url: s.cover_url
      }))
      .filter((s) => !s.isPremium || hasPremium);
    playSong(normalized, queue.length ? queue : [normalized]);
  }

  async function handlePlayAlbumResult(event, item) {
    event.preventDefault();
    event.stopPropagation();
    const albumId = item.source_id;
    if (String(currentSong?.albumId || currentSong?.album_id) === String(albumId)) {
      setPlaying(!isPlaying);
      return;
    }
    try {
      const raw = await getPublicAlbumTracks(albumId);
      const tracks = (Array.isArray(raw) ? raw : []).map((t) => ({
        ...normalizeMediaItem(t),
        albumId
      }));
      const playable = tracks.filter((t) => !t.isPremium || hasPremium);
      if (!playable.length) {
        notify('Album này hiện chưa có bài hát khả dụng.', 'info');
        return;
      }
      playSong(playable[0], playable);
    } catch (err) {
      notify(err?.message || 'Không thể phát album này.', 'error');
    }
  }

  function renderSongsSection(items, showMoreBtn = false) {
    if (!items.length) return null;
    return (
      <section className="sr-section">
        <div className="sr-section-head">
          <h2>Bài hát</h2>
          {showMoreBtn && grouped.songs.length > items.length && (
            <button type="button" className="sr-more-btn" onClick={() => setActiveTab('MEDIA')}>
              Thêm
            </button>
          )}
        </div>
        <div className="sr-songs-grid">
          {items.map((item) => {
            const isTrackPlaying = String(currentSong?.id) === String(item.source_id) && isPlaying;
            return (
              <div key={`MEDIA-${item.source_id}`} className={`sr-song-card ${isTrackPlaying ? 'is-playing' : ''}`}>
                <div className="sr-song-thumb-wrap">
                  <img
                    src={resolveApiUrl(item.cover_url) || '/album.svg'}
                    alt={item.title}
                    className="sr-song-thumb"
                    loading="lazy"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  <button
                    type="button"
                    className={`sr-mini-play ${isTrackPlaying ? 'is-active' : ''}`}
                    onClick={() => handlePlaySongResult(item, grouped.songs)}
                    aria-label={isTrackPlaying ? 'Tạm dừng' : 'Phát'}
                  >
                    <img src={isTrackPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                  </button>
                </div>
                <div className="sr-song-meta">
                  <Link to={`/media/${item.source_id}`} className="sr-song-title" title={item.title}>
                    {item.title}
                  </Link>
                  <p className="sr-song-artist" title={item.artist_names || ''}>
                    {item.artist_names || 'Nghệ sĩ K-Square'}
                  </p>
                  <div className="sr-song-tags">
                    {item.album_name && <span className="sr-song-album" title={item.album_name}>{item.album_name}</span>}
                    {item.access_tier === 'PREMIUM' && <span className="sr-badge-premium">Premium</span>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  function renderArtistsSection(items, showMoreBtn = false) {
    if (!items.length) return null;
    return (
      <section className="sr-section">
        <div className="sr-section-head">
          <h2>Nghệ sĩ</h2>
          {showMoreBtn && grouped.artists.length > items.length && (
            <button type="button" className="sr-more-btn" onClick={() => setActiveTab('ARTIST')}>
              Thêm
            </button>
          )}
        </div>
        <div className="sr-artists-grid">
          {items.map((item) => (
            <Link key={`ARTIST-${item.source_id}`} to={`/artists/${item.source_id}`} className="sr-artist-card">
              <div className="sr-artist-avatar-wrap">
                <img
                  src={resolveApiUrl(item.cover_url) || `/api/media/artists/${item.source_id}/avatar`}
                  alt={item.title}
                  className="sr-artist-avatar"
                  loading="lazy"
                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/default_user_image.svg'; }}
                />
              </div>
              <span className="sr-artist-name" title={item.title}>{item.title}</span>
              <span className="sr-artist-role">Nghệ sĩ</span>
            </Link>
          ))}
        </div>
      </section>
    );
  }

  function renderAlbumsSection(items, showMoreBtn = false) {
    if (!items.length) return null;
    return (
      <section className="sr-section">
        <div className="sr-section-head">
          <h2>Album</h2>
          {showMoreBtn && grouped.albums.length > items.length && (
            <button type="button" className="sr-more-btn" onClick={() => setActiveTab('ALBUM')}>
              Thêm
            </button>
          )}
        </div>
        <div className="sr-cards-grid">
          {items.map((item) => {
            const isAlPlaying = String(currentSong?.albumId || currentSong?.album_id) === String(item.source_id) && isPlaying;
            return (
              <Link key={`ALBUM-${item.source_id}`} to={`/albums/${item.source_id}`} className="sr-square-card">
                <div className="sr-square-cover-wrap">
                  <img
                    src={resolveApiUrl(item.cover_url) || `/api/media/albums/${item.source_id}/cover`}
                    alt={item.title}
                    className="sr-square-cover"
                    loading="lazy"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  <button
                    type="button"
                    className={`sr-hover-play ${isAlPlaying ? 'is-active' : ''}`}
                    onClick={(e) => handlePlayAlbumResult(e, item)}
                    title={isAlPlaying ? 'Tạm dừng' : 'Phát album'}
                  >
                    <img src={isAlPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                  </button>
                </div>
                <span className="sr-card-title" title={item.title}>{item.title}</span>
                <span className="sr-card-sub" title={item.artist_names || 'Album'}>
                  {item.artist_names || 'Album'}
                </span>
              </Link>
            );
          })}
        </div>
      </section>
    );
  }

  function renderPlaylistsSection(items, showMoreBtn = false) {
    if (!items.length) return null;
    return (
      <section className="sr-section">
        <div className="sr-section-head">
          <h2>Playlist</h2>
          {showMoreBtn && grouped.playlists.length > items.length && (
            <button type="button" className="sr-more-btn" onClick={() => setActiveTab('PLAYLIST')}>
              Thêm
            </button>
          )}
        </div>
        <div className="sr-cards-grid">
          {items.map((item) => (
            <Link key={`PLAYLIST-${item.source_id}`} to={`/playlists/${item.source_id}`} className="sr-square-card">
              <div className="sr-square-cover-wrap">
                <img
                  src={resolveApiUrl(item.cover_url) || '/album.svg'}
                  alt={item.title}
                  className="sr-square-cover"
                  loading="lazy"
                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                />
              </div>
              <span className="sr-card-title" title={item.title}>{item.title}</span>
              <span className="sr-card-sub">{item.artist_names || 'Playlist K-Square'}</span>
            </Link>
          ))}
        </div>
      </section>
    );
  }

  const tabCounts = {
    all: results.length,
    MEDIA: grouped.songs.length,
    PLAYLIST: grouped.playlists.length,
    ARTIST: grouped.artists.length,
    ALBUM: grouped.albums.length
  };

  return (
    <div className="sr-page">
      <div className="sr-header">
        <h1 className="sr-title">
          {urlQuery ? `Kết quả tìm kiếm` : 'Tìm kiếm'}
        </h1>
        {urlQuery && !loading && (
          <p className="sr-query-caption">
            Từ khóa: <strong>&ldquo;{urlQuery}&rdquo;</strong> • {results.length} kết quả
          </p>
        )}
      </div>

      {!urlQuery ? (
        <div className="sr-empty-trending">
          <h2>Từ khóa nổi bật</h2>
          <div className="sr-trending-chips">
            {trending.map((item) => (
              <button
                key={item.keyword}
                type="button"
                className="sr-trending-chip"
                onClick={() => {
                  recordSearchHistory(item.keyword).catch(() => {});
                  navigate(`/search?q=${encodeURIComponent(item.keyword)}`);
                }}
              >
                {item.keyword}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="sr-tabs" role="tablist">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`sr-tab-btn ${activeTab === tab.id ? 'is-active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tabCounts[tab.id] > 0 && <span className="sr-tab-count">{tabCounts[tab.id]}</span>}
              </button>
            ))}
          </div>

          {loading ? (
            <LoadingState label={`Đang tìm "${urlQuery}"...`} />
          ) : error ? (
            <ErrorState error={error} onRetry={() => navigate(`/search?q=${encodeURIComponent(urlQuery)}`)} />
          ) : results.length === 0 ? (
            <div className="sr-empty-box">
              <h3>Không tìm thấy kết quả phù hợp</h3>
              <p>Hãy thử lại với từ khóa khác (tên bài hát, ca sĩ, album hoặc playlist).</p>
            </div>
          ) : activeTab === 'all' ? (
            <div className="sr-sections-stack">
              {renderSongsSection(grouped.songs.slice(0, 6), true)}
              {renderArtistsSection(grouped.artists.slice(0, 6), true)}
              {renderAlbumsSection(grouped.albums.slice(0, 6), true)}
              {renderPlaylistsSection(grouped.playlists.slice(0, 6), true)}
            </div>
          ) : activeTab === 'MEDIA' ? (
            grouped.songs.length ? renderSongsSection(grouped.songs) : <div className="sr-empty-box">Không có bài hát nào khớp từ khóa này.</div>
          ) : activeTab === 'ARTIST' ? (
            grouped.artists.length ? renderArtistsSection(grouped.artists) : <div className="sr-empty-box">Không có nghệ sĩ nào khớp từ khóa này.</div>
          ) : activeTab === 'ALBUM' ? (
            grouped.albums.length ? renderAlbumsSection(grouped.albums) : <div className="sr-empty-box">Không có album nào khớp từ khóa này.</div>
          ) : (
            grouped.playlists.length ? renderPlaylistsSection(grouped.playlists) : <div className="sr-empty-box">Không có playlist nào khớp từ khóa này.</div>
          )}
        </>
      )}
    </div>
  );
}

export default Search;
