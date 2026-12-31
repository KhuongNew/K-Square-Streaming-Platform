import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import ArtistLinks from '../components/ArtistLinks';
import {
  getDiscoverCollection,
  getDiscoverSections,
  getPublicAlbumTracks,
  normalizeMediaItem
} from '../services/catalogApi';
import { resolveApiUrl } from '../services/apiClient';
import { getCached, setCached } from '../utils/pageCache';
import SmartMoodPanel from '../components/smartmood/SmartMoodPanel';
import '../assets/css/Discover.css';

function getVietnameseGreeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Chào buổi sáng';
  if (hour >= 12 && hour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export default function Discover() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((s) => s.user);
  const { currentSong, isPlaying, playSong, setPlaying, shuffle, toggleShuffle } = usePlayerStore();

  const [sections, setSections] = useState(() => getCached('discover_sections', 180000));
  const [loading, setLoading] = useState(() => !getCached('discover_sections', 180000));
  const [error, setError] = useState(null);
  const [bannerOffset, setBannerOffset] = useState(0);
  const [chartOffset, setChartOffset] = useState(0);
  const [showAllTopics, setShowAllTopics] = useState(false);
  const [activeKey, setActiveKey] = useState(null);
  const [busyKey, setBusyKey] = useState(null);

  const loadSections = useCallback(async () => {
    const cached = getCached('discover_sections', 180000);
    if (cached) {
      setSections(cached);
      setLoading(false);
      // Background refresh quietly
      getDiscoverSections().then((fresh) => {
        setCached('discover_sections', fresh);
        setSections(fresh);
      }).catch(() => {});
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getDiscoverSections();
      setCached('discover_sections', data);
      setSections(data);
    } catch (err) {
      setError(err?.message || 'Không thể tải trang Khám phá');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  const hasPremiumAccess = Boolean(user?.isPremium || user?.role === 'ADMIN');

  const playSingleTrack = (rawTrack, rawQueue = null, key = null) => {
    const track = normalizeMediaItem(rawTrack);
    if (track.isPremium && !hasPremiumAccess) {
      navigate('/plans');
      return;
    }
    if (String(currentSong?.id) === String(track.id)) {
      setPlaying(!isPlaying);
      return;
    }
    const queue = (rawQueue || [rawTrack])
      .map(normalizeMediaItem)
      .filter((item) => !item.isPremium || hasPremiumAccess);
    setActiveKey(key || `track-${track.id}`);
    playSong(track, queue.length ? queue : [track]);
  };

  const playCollection = async (slug, { randomize = false, keyPrefix = 'col' } = {}) => {
    const key = `${keyPrefix}-${slug}`;
    if (activeKey === key && currentSong) {
      setPlaying(!isPlaying);
      return;
    }
    if (busyKey === key) return;
    setBusyKey(key);
    try {
      const data = await getDiscoverCollection(slug);
      const allTracks = (data.tracks || []).map(normalizeMediaItem);
      const playable = allTracks.filter((t) => !t.isPremium || hasPremiumAccess);
      if (!playable.length) {
        if (allTracks.length && !hasPremiumAccess) {
          navigate('/plans');
        } else {
          notify('Danh sách này hiện chưa có bài hát khả dụng.', 'info');
        }
        return;
      }
      const queue = randomize ? shuffleArray(playable) : playable;
      if (randomize && !shuffle) toggleShuffle();
      setActiveKey(key);
      playSong(queue[0], queue);
      if (randomize) {
        notify(`Đang phát ngẫu nhiên: ${data.title}`, 'success');
      }
    } catch (err) {
      notify(err?.message || 'Không phát được danh sách này.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const playAlbum = async (e, album) => {
    e.stopPropagation();
    const key = `album-${album.id}`;
    const isAlbumLoaded = String(currentSong?.albumId || currentSong?.album_id) === String(album.id);
    if (isAlbumLoaded) {
      setPlaying(!isPlaying);
      return;
    }
    if (busyKey === key) return;
    setBusyKey(key);
    try {
      const rawTracks = await getPublicAlbumTracks(album.id);
      const tracks = (Array.isArray(rawTracks) ? rawTracks : []).map((t) => ({
        ...normalizeMediaItem(t),
        albumId: album.id
      }));
      const playable = tracks.filter((t) => !t.isPremium || hasPremiumAccess);
      if (!playable.length) {
        if (tracks.length && !hasPremiumAccess) navigate('/plans');
        else notify('Album này chưa có bài hát nào.', 'info');
        return;
      }
      setActiveKey(key);
      playSong(playable[0], playable);
    } catch (err) {
      notify(err?.message || 'Không thể phát album này.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const renderCollectionRow = (title, items = [], { badge = null, morePath = null } = {}) => {
    if (!items?.length) return null;
    return (
      <section className="dc-v2-section">
        <div className="dc-v2-section-head">
          <h2 className="dc-v2-section-title">{title}</h2>
          {morePath && (
            <button type="button" className="dc-v2-more-link" onClick={() => navigate(morePath)}>
              Thêm
            </button>
          )}
        </div>
        <div className="dc-v2-card-row">
          {items.map((col) => {
            const key = `col-${col.slug}`;
            const isThisPlaying = activeKey === key && isPlaying;
            return (
              <div
                key={col.slug}
                className="dc-v2-square-card"
                onClick={() => navigate(`/discover/collection/${col.slug}`)}
              >
                <div className="dc-v2-square-cover-wrap">
                  <img
                    src={resolveApiUrl(col.coverUrl) || '/album.svg'}
                    alt={col.title}
                    className="dc-v2-square-cover"
                    loading="lazy"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  {badge && <span className="dc-v2-lossless-badge">{badge}</span>}
                  <span className="dc-v2-cover-overlay-title">{col.title}</span>
                  <button
                    type="button"
                    className={`dc-v2-hover-play ${isThisPlaying ? 'is-active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      playCollection(col.slug);
                    }}
                    title={isThisPlaying ? 'Tạm dừng' : `Phát ${col.title}`}
                    aria-label={isThisPlaying ? 'Tạm dừng' : `Phát ${col.title}`}
                  >
                    <img src={isThisPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                  </button>
                </div>
                <h3 className="dc-v2-card-title" title={col.title}>{col.title}</h3>
                <p className="dc-v2-card-sub" title={col.subtitle}>{col.subtitle}</p>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  if (loading) {
    return (
      <div className="dc-v2-page">
        <div className="dc-v2-loading">Đang tải không gian Khám phá K-Square...</div>
      </div>
    );
  }

  if (error || !sections) {
    return (
      <div className="dc-v2-page">
        <div className="dc-v2-error">
          <p>{error || 'Không tải được dữ liệu Khám phá.'}</p>
          <button type="button" className="dc-v2-back-btn" onClick={loadSections}>Thử lại</button>
        </div>
      </div>
    );
  }

  const banners = sections.banners || [];
  const visibleBanners = banners.length >= 2
    ? [banners[bannerOffset % banners.length], banners[(bannerOffset + 1) % banners.length]]
    : banners;

  const topics = sections.topics || [];
  const displayedTopics = showAllTopics ? topics : topics.slice(0, 12);

  return (
    <div className="dc-v2-page">
      {/* ─── ẢNH 1: LỜI CHÀO & BANNER CAROUSEL ĐÔI ─── */}
      <section className="dc-v2-section">
        <h1 className="dc-v2-greeting">{getVietnameseGreeting()}</h1>
        <div className="dc-v2-banner-carousel">
          {banners.length > 2 && (
            <button
              type="button"
              className="dc-v2-carousel-arrow dc-v2-carousel-arrow--left"
              onClick={() => setBannerOffset((o) => (o - 1 + banners.length) % banners.length)}
              aria-label="Banner trước"
            >
              ‹
            </button>
          )}
          <div className="dc-v2-banner-grid">
            {visibleBanners.map((b) => {
              const key = `col-${b.slug}`;
              const isThisPlaying = activeKey === key && isPlaying;
              return (
                <div
                  key={b.slug}
                  className="dc-v2-banner-card"
                  onClick={() => navigate(`/discover/collection/${b.slug}`)}
                >
                  <img
                    src={resolveApiUrl(b.coverUrl) || '/album.svg'}
                    alt={b.title}
                    className="dc-v2-banner-bg"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  <div className="dc-v2-banner-scrim" />
                  <div className="dc-v2-banner-content">
                    <span className="dc-v2-banner-tag">K-SQUARE PICK</span>
                    <h2 className="dc-v2-banner-title">{b.title}</h2>
                    <p className="dc-v2-banner-sub">{b.description || b.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    className={`dc-v2-hover-play ${isThisPlaying ? 'is-active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      playCollection(b.slug);
                    }}
                    title={isThisPlaying ? 'Tạm dừng' : `Phát ${b.title}`}
                    aria-label={isThisPlaying ? 'Tạm dừng' : `Phát ${b.title}`}
                  >
                    <img src={isThisPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                  </button>
                </div>
              );
            })}
          </div>
          {banners.length > 2 && (
            <button
              type="button"
              className="dc-v2-carousel-arrow dc-v2-carousel-arrow--right"
              onClick={() => setBannerOffset((o) => (o + 1) % banners.length)}
              aria-label="Banner tiếp"
            >
              ›
            </button>
          )}
        </div>
      </section>

      {/* ─── SMART MOOD AI PANEL ─── */}
      <section className="dc-v2-section">
        <SmartMoodPanel />
      </section>

      {/* ─── ẢNH 1: CHỦ ĐỀ (bấm vào ra danh sách như ảnh 1-a, 1-b) ─── */}
      <section className="dc-v2-section">
        <div className="dc-v2-section-head">
          <h2 className="dc-v2-section-title">Chủ Đề</h2>
          {topics.length > 12 && (
            <button
              type="button"
              className="dc-v2-more-link"
              onClick={() => setShowAllTopics((v) => !v)}
            >
              {showAllTopics ? 'Thu gọn' : 'Thêm'}
            </button>
          )}
        </div>
        <div className="dc-v2-topics-grid">
          {displayedTopics.map((topic) => (
            <button
              key={topic.slug}
              type="button"
              className="dc-v2-topic-card"
              style={{ background: topic.gradient }}
              onClick={() => navigate(`/discover/topic/${topic.slug}`)}
            >
              <span className="dc-v2-topic-name">{topic.name}</span>
              <img
                src={resolveApiUrl(topic.coverUrl) || '/album.svg'}
                alt={topic.name}
                className="dc-v2-topic-art"
                loading="lazy"
                onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
              />
            </button>
          ))}
        </div>
      </section>

      {/* ─── ẢNH 2: BẢNG XẾP HẠNG (3 cột rõ ràng + mũi tên trượt sang 2 bảng còn lại) ─── */}
      <section className="dc-v2-section">
        <div className="dc-v2-section-head">
          <h2 className="dc-v2-section-title">Bảng Xếp Hạng</h2>
          {(sections.charts || []).length > 3 && (
            <div className="dc-v2-chart-nav">
              <button
                type="button"
                className="dc-v2-chart-nav-btn"
                disabled={chartOffset <= 0}
                onClick={() => setChartOffset((o) => Math.max(0, o - 1))}
                aria-label="Xem bảng xếp hạng trước"
                title="Bảng trước"
              >
                ‹
              </button>
              <button
                type="button"
                className="dc-v2-chart-nav-btn"
                disabled={chartOffset >= (sections.charts || []).length - 3}
                onClick={() => setChartOffset((o) => Math.min((sections.charts || []).length - 3, o + 1))}
                aria-label="Xem 2 bảng xếp hạng còn lại"
                title="Xem tiếp"
              >
                ›
              </button>
            </div>
          )}
        </div>
        <div className="dc-v2-charts-carousel">
          <div className="dc-v2-charts-grid">
            {(sections.charts || []).slice(chartOffset, chartOffset + 3).map((chart) => {
            const chartKey = `col-${chart.slug}`;
            const isChartPlaying = activeKey === chartKey && isPlaying;
            return (
              <div
                key={chart.slug}
                className="dc-v2-chart-col"
                style={{ background: chart.gradient }}
              >
                <div className="dc-v2-chart-head">
                  <button
                    type="button"
                    className="dc-v2-chart-title-btn"
                    onClick={() => navigate(`/discover/collection/${chart.slug}`)}
                    title={chart.title}
                  >
                    <span>{chart.title}</span>
                    <span className="dc-v2-chart-arrow">›</span>
                  </button>
                  <button
                    type="button"
                    className={`dc-v2-chart-play-pill ${isChartPlaying ? 'is-active' : ''}`}
                    onClick={() => playCollection(chart.slug)}
                  >
                    <span>{isChartPlaying ? 'Tạm dừng' : 'Phát'}</span>
                    <span className="dc-v2-chart-play-circle">
                      <img src={isChartPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                    </span>
                  </button>
                </div>

                <div className="dc-v2-chart-list">
                  {(chart.tracks || []).map((rawTrack, idx) => {
                    const track = normalizeMediaItem(rawTrack);
                    const isTrackPlaying = String(currentSong?.id) === String(track.id) && isPlaying;
                    return (
                      <div
                        key={track.id}
                        className={`dc-v2-chart-row ${isTrackPlaying ? 'is-playing' : ''}`}
                        onClick={() => navigate(`/media/${track.id}`)}
                      >
                        <span className={`dc-v2-chart-rank rank-${idx + 1}`}>{idx + 1}</span>
                        <div className="dc-v2-chart-thumb-wrap">
                          <img
                            src={track.cover}
                            alt={track.title}
                            className="dc-v2-chart-thumb"
                            loading="lazy"
                            onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                          />
                          <button
                            type="button"
                            className={`dc-v2-mini-play ${isTrackPlaying ? 'is-active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              playSingleTrack(rawTrack, chart.tracks, chartKey);
                            }}
                            aria-label={isTrackPlaying ? 'Tạm dừng' : 'Phát'}
                          >
                            <img src={isTrackPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                          </button>
                        </div>
                        <div className="dc-v2-chart-info">
                          <div className="dc-v2-chart-song-title" title={track.title}>{track.title}</div>
                          <div className="dc-v2-chart-song-meta" onClick={(e) => e.stopPropagation()}>
                            {track.isPremium && <span className="dc-v2-quality-tag">Lossless</span>}
                            <span className="dc-v2-chart-artist">
                              <ArtistLinks artists={track.artistLinks} fallback={track.artist} />
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </section>

      {/* ─── ẢNH 3: REPLAY 2026 ─── */}
      {renderCollectionRow('Replay 2026', sections.replay2026)}

      {/* ─── ẢNH 3: NGHỆ SĨ THỊNH HÀNH ─── */}
      <section className="dc-v2-section">
        <div className="dc-v2-section-head">
          <h2 className="dc-v2-section-title">Nghệ Sĩ Thịnh Hành</h2>
          <button type="button" className="dc-v2-more-link" onClick={() => navigate('/artists')}>
            Thêm
          </button>
        </div>
        <div className="dc-v2-artists-row">
          {(sections.trendingArtists || []).map((ar) => {
            const topTrack = ar.topTrack ? normalizeMediaItem(ar.topTrack) : null;
            const isTopPlaying = topTrack && String(currentSong?.id) === String(topTrack.id) && isPlaying;
            return (
              <div
                key={ar.id}
                className="dc-v2-artist-portrait"
                onClick={() => navigate(`/artists/${ar.id}`)}
              >
                <img
                  src={resolveApiUrl(ar.avatarUrl) || '/default_user_image.svg'}
                  alt={ar.name}
                  className="dc-v2-artist-bg"
                  loading="lazy"
                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/default_user_image.svg'; }}
                />
                <div className="dc-v2-artist-scrim" />
                <div className="dc-v2-artist-body">
                  <div className="dc-v2-artist-header">
                    <div>
                      <h3 className="dc-v2-artist-name">{ar.name}</h3>
                      <p className="dc-v2-artist-followers">
                        {Number(ar.followerCount || 0).toLocaleString('vi-VN')} người yêu thích
                      </p>
                    </div>
                  </div>
                  {topTrack && (
                    <div
                      className="dc-v2-artist-track"
                      onClick={(e) => {
                        e.stopPropagation();
                        playSingleTrack(ar.topTrack, [ar.topTrack], `artist-top-${ar.id}`);
                      }}
                    >
                      <div className="dc-v2-artist-track-thumb-wrap">
                        <img
                          src={topTrack.cover}
                          alt={topTrack.title}
                          className="dc-v2-artist-track-thumb"
                          onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                        />
                        <span className={`dc-v2-mini-play ${isTopPlaying ? 'is-active' : ''}`}>
                          <img src={isTopPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                        </span>
                      </div>
                      <div className="dc-v2-artist-track-meta">
                        <div className="dc-v2-artist-track-title" title={topTrack.title}>{topTrack.title}</div>
                        <div className="dc-v2-artist-track-sub">{ar.name}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── ẢNH 4: VŨ TRỤ NHẠC VIỆT & TÂM TRẠNG HÔM NAY ─── */}
      {renderCollectionRow('Vũ Trụ Nhạc Việt', sections.vietUniverse)}
      {renderCollectionRow('Tâm Trạng Hôm Nay', sections.moodToday)}

      {/* ─── ẢNH 5: TOP 100 & 14 THẺ PHÁT NGẪU NHIÊN TỨC THÌ ─── */}
      {renderCollectionRow('Top 100', sections.top100)}

      <section className="dc-v2-section">
        <div className="dc-v2-quickmix-grid">
          {(sections.quickMixes || []).map((mix) => {
            const mixKey = `mix-${mix.slug}`;
            const isMixPlaying = activeKey === mixKey && isPlaying;
            return (
              <button
                key={mix.slug}
                type="button"
                className={`dc-v2-quickmix-card ${isMixPlaying ? 'is-playing' : ''}`}
                style={{ background: mix.gradient }}
                onClick={() => playCollection(mix.slug, { randomize: true, keyPrefix: 'mix' })}
                title={`Bấm để phát ngẫu nhiên: ${mix.title}`}
              >
                <span className="dc-v2-quickmix-title">{mix.title}</span>
                <div className="dc-v2-quickmix-art-wrap">
                  <img
                    src={resolveApiUrl(mix.coverUrl) || '/album.svg'}
                    alt={mix.title}
                    className="dc-v2-quickmix-art"
                    loading="lazy"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  <span className={`dc-v2-quickmix-play ${isMixPlaying ? 'is-active' : ''}`}>
                    <img src={isMixPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ─── ẢNH 6: ĐANG ĐƯỢC YÊU THÍCH & VIP: ÂM THANH LOSSLESS ─── */}
      {renderCollectionRow('Đang Được Yêu Thích', sections.mostLoved)}
      {renderCollectionRow('VIP: Âm Thanh Lossless', sections.vipLossless, { badge: 'Lossless' })}

      {/* ─── ẢNH 7: SINGLE MỚI PHÁT HÀNH & ALBUM HOT ─── */}
      <section className="dc-v2-section">
        <div className="dc-v2-section-head">
          <h2 className="dc-v2-section-title">Single Mới Phát Hành</h2>
          <button
            type="button"
            className="dc-v2-shuffle-pill"
            onClick={() => {
              const tracks = (sections.newSingles || []).map(normalizeMediaItem).filter((t) => !t.isPremium || hasPremiumAccess);
              if (!tracks.length) return;
              const shuffled = shuffleArray(tracks);
              if (!shuffle) toggleShuffle();
              setActiveKey('new-singles');
              playSong(shuffled[0], shuffled);
            }}
          >
            <span>Nghe ngẫu nhiên</span>
            <img src="/Shuffle.svg" alt="" />
          </button>
        </div>
        <div className="dc-v2-singles-grid">
          {(sections.newSingles || []).map((rawTrack) => {
            const track = normalizeMediaItem(rawTrack);
            const isTrackPlaying = String(currentSong?.id) === String(track.id) && isPlaying;
            return (
              <div
                key={track.id}
                className={`dc-v2-single-item ${isTrackPlaying ? 'is-playing' : ''}`}
                onClick={() => navigate(`/media/${track.id}`)}
              >
                <div className="dc-v2-single-thumb-wrap">
                  <img
                    src={track.cover}
                    alt={track.title}
                    className="dc-v2-single-thumb"
                    loading="lazy"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  <button
                    type="button"
                    className={`dc-v2-mini-play ${isTrackPlaying ? 'is-active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      playSingleTrack(rawTrack, sections.newSingles, 'new-singles');
                    }}
                    aria-label={isTrackPlaying ? 'Tạm dừng' : 'Phát'}
                  >
                    <img src={isTrackPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                  </button>
                </div>
                <div className="dc-v2-single-info">
                  <div className="dc-v2-single-title" title={track.title}>{track.title}</div>
                  <div className="dc-v2-single-artist" onClick={(e) => e.stopPropagation()}>
                    <ArtistLinks artists={track.artistLinks} fallback={track.artist} />
                  </div>
                  <div className="dc-v2-single-likes">♥ {track.favoriteCount.toLocaleString('vi-VN')}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="dc-v2-section">
        <div className="dc-v2-section-head">
          <h2 className="dc-v2-section-title">Album Hot</h2>
          <button type="button" className="dc-v2-more-link" onClick={() => navigate('/albums')}>
            Thêm
          </button>
        </div>
        <div className="dc-v2-card-row">
          {(sections.hotAlbums || []).map((al) => {
            const isAlPlaying = String(currentSong?.albumId || currentSong?.album_id) === String(al.id) && isPlaying;
            return (
              <div
                key={al.id}
                className="dc-v2-square-card"
                onClick={() => navigate(`/albums/${al.id}`)}
              >
                <div className="dc-v2-square-cover-wrap">
                  <img
                    src={resolveApiUrl(al.coverUrl) || '/album.svg'}
                    alt={al.title}
                    className="dc-v2-square-cover"
                    loading="lazy"
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
                  />
                  <button
                    type="button"
                    className={`dc-v2-hover-play ${isAlPlaying ? 'is-active' : ''}`}
                    onClick={(e) => playAlbum(e, al)}
                    title={isAlPlaying ? 'Tạm dừng album' : `Phát album ${al.title}`}
                    aria-label={isAlPlaying ? 'Tạm dừng album' : `Phát album ${al.title}`}
                  >
                    <img src={isAlPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
                  </button>
                </div>
                <h3 className="dc-v2-card-title" title={al.title}>{al.title}</h3>
                <p className="dc-v2-card-sub" onClick={(e) => e.stopPropagation()}>
                  <ArtistLinks artists={al.artists} fallback="K-Square" /> • ♥ {Number(al.favoriteCount || 0).toLocaleString('vi-VN')}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── ẢNH 8: QUỐC TẾ NỔI BẬT & HIT CŨ MÃI ĐỈNH ─── */}
      {renderCollectionRow('Quốc Tế Nổi Bật', sections.international)}
      {renderCollectionRow('Hit Cũ Mãi Đỉnh', sections.classicHits)}

      {/* ─── ẢNH 9: YÊU & CHILL ─── */}
      {renderCollectionRow('Yêu & Chill', sections.loveAndChill)}
    </div>
  );
}
