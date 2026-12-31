import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  getPublicAlbumTracks,
  listPublicAlbums,
  listPublicArtists,
  normalizeAlbum,
  normalizeArtist,
  normalizeMediaItem
} from '../services/catalogApi';
import {
  listMedia,
  listPopularMedia,
  listRecommendations,
  listTrendingMedia
} from '../services/mediaApi';
import {
  addMediaToDefaultPlaylist,
  followArtist,
  getFavoriteIds,
  getFollowedArtistIds,
  unfollowArtist
} from '../services/userLibraryApi';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import { getCached, setCached } from '../utils/pageCache';
import MediaCard from '../components/MediaCard';
import SongTable from '../components/SongTable';
import ArtistLinks from '../components/ArtistLinks';
import RecommendationNotice from '../components/smartmood/RecommendationNotice';
import { MOOD_LABELS, MOOD_META } from '../constants/smartMood';
import '../assets/css/home.css';
import '../assets/css/song-table.css';
import '../assets/css/smartMood.css';

const EMPTY_HOME_DATA = {
  topSongs: [],
  newReleases: [],
  trendingSongs: [],
  artists: [],
  albums: []
};

const MOOD_STATIONS = [
  {
    code: 'ENERGETIC',
    title: 'Năng Lượng & Sôi Động',
    desc: 'Nhịp điệu bùng nổ cho tập gym, chạy bộ và khởi đầu ngày mới.',
    gradient: 'linear-gradient(135deg, #f97316 0%, #db2777 100%)'
  },
  {
    code: 'HAPPY_CHILL',
    title: 'Vui Vẻ & Thư Giãn',
    desc: 'Giai điệu nhẹ nhàng, tươi sáng cho buổi chiều cafe cuối tuần.',
    gradient: 'linear-gradient(135deg, #10b981 0%, #0ea5e9 100%)'
  },
  {
    code: 'SAD_BALLAD',
    title: 'Lắng Đọng & Ballad',
    desc: 'Những bản tình ca sâu lắng chạm cảm xúc trong đêm mưa.',
    gradient: 'linear-gradient(135deg, #6366f1 0%, #3b82f6 100%)'
  },
  {
    code: 'FOCUS_ACOUSTIC',
    title: 'Tập Trung & Acoustic',
    desc: 'Âm thanh mộc mạc, êm dịu giúp học bài và làm việc hiệu quả.',
    gradient: 'linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)'
  }
];

function formatFollowers(count) {
  const n = Number(count || 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M người theo dõi`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K người theo dõi`;
  return `${n.toLocaleString('vi-VN')} người theo dõi`;
}

// ==================== SUB-COMPONENTS ====================

function HeroSection({ onPlayRecommended, onOpenSmartMood, hasRecommended }) {
  return (
    <section className="hero-section hero-section--v2">
      <div className="hero-v2-overlay" />
      <div className="hero-content hero-content--v2">
        <span className="hero-eyebrow">K-SQUARE · SMART MOOD STREAMING</span>
        <h1 className="hero-title hero-title--v2">
          Âm nhạc chạm đúng <span className="text-pink">cảm xúc của bạn</span>
        </h1>
        <p className="hero-description hero-description--v2">
          Kho hơn 1.300 ca khúc chuẩn chất lượng cao cùng hệ thống AI Smart Mood tự động phân tích 53 đặc trưng âm thanh, thấu hiểu tâm trạng và gu nghe nhạc riêng của bạn.
        </p>
        <div className="hero-buttons">
          <button
            type="button"
            className="btn-hero-primary"
            onClick={onPlayRecommended}
            disabled={!hasRecommended}
          >
            <img src="/Play.svg" alt="" className="hero-btn-icon" />
            <span>Phát Gợi Ý AI Ngay</span>
          </button>
          <button type="button" className="btn-hero-secondary" onClick={onOpenSmartMood}>
            Khám phá Smart Mood
          </button>
        </div>
        <div className="hero-stat-pills">
          <span>1.300+ Bài hát</span>
          <span>700+ Nghệ sĩ</span>
          <span>4 Phân khúc AI Smart Mood</span>
        </div>
      </div>
    </section>
  );
}

function SmartRecommendationSection({
  sectionRef,
  songs,
  recMeta,
  activeMood,
  loadingMood,
  favoritedIds,
  onSelectMood,
  onPlayAll
}) {
  return (
    <section className="home-block home-smart-block" ref={sectionRef}>
      <div className="home-section-head">
        <div>
          <h2 className="section-title">
            Gợi Ý <span className="text-pink">Cá Nhân Hóa AI</span>
          </h2>
          <p className="home-section-sub">
            Chọn tâm trạng hoặc đánh giá Hợp gu / Chưa hợp để AI học nhanh gu nhạc của bạn
          </p>
        </div>
        <div className="home-section-head-actions">
          {songs.length > 0 && (
            <button type="button" className="home-pill-play-btn" onClick={onPlayAll}>
              <img src="/Play.svg" alt="" />
              <span>Phát tất cả</span>
            </button>
          )}
          <Link className="home-see-all-link" to="/discover">
            Mở Smart Mood đầy đủ →
          </Link>
        </div>
      </div>

      <div className="home-mood-pills" role="group" aria-label="Lọc nhanh theo tâm trạng AI">
        <button
          type="button"
          className={`home-mood-pill ${!activeMood ? 'is-active' : ''}`}
          onClick={() => onSelectMood('')}
          disabled={loadingMood}
        >
          <span>Dành cho bạn</span>
        </button>
        {MOOD_LABELS.map((code) => {
          const meta = MOOD_META[code];
          const isActive = activeMood === code;
          return (
            <button
              key={code}
              type="button"
              className={`home-mood-pill ${isActive ? 'is-active' : ''}`}
              style={{ '--pill-color': meta.color }}
              onClick={() => onSelectMood(code)}
              disabled={loadingMood}
            >
              <span>{meta.short}</span>
            </button>
          );
        })}
      </div>

      {recMeta && (
        <RecommendationNotice
          strategy={recMeta.strategy}
          overrideReason={recMeta.overrideReason}
          targetMood={recMeta.targetMood || activeMood}
          className="sm-home-notice"
        />
      )}

      {loadingMood ? (
        <div className="home-grid-6">
          {Array(6).fill(0).map((_, idx) => (
            <div key={idx} className="home-card-skeleton" />
          ))}
        </div>
      ) : songs.length > 0 ? (
        <div className="home-grid-6">
          {songs.slice(0, 6).map((song) => (
            <MediaCard
              key={song.id}
              media={song}
              queue={songs}
              initialFavorited={favoritedIds.includes(Number(song.id))}
              recommendation={{
                strategy: recMeta?.strategy || 'PERSONALIZED',
                moodContext: recMeta?.targetMood || activeMood || song.mood_label
              }}
            />
          ))}
        </div>
      ) : (
        <div className="home-empty-inline">
          Chưa có bài hát gợi ý cho tâm trạng này. Hãy thử chọn tâm trạng khác nhé.
        </div>
      )}
    </section>
  );
}

function NewReleasesSection({ songs, favoritedIds }) {
  if (!songs.length) return null;
  return (
    <section className="home-block">
      <div className="home-section-head">
        <div>
          <h2 className="section-title">
            Bài Hát <span className="text-pink">Mới Phát Hành</span>
          </h2>
          <p className="home-section-sub">Cập nhật liên tục các bản thu mới và nổi bật nhất</p>
        </div>
        <Link className="home-see-all-link" to="/home/media/new-releases">
          Xem tất cả →
        </Link>
      </div>
      <div className="home-grid-6">
        {songs.slice(0, 6).map((song) => (
          <MediaCard
            key={song.id}
            media={song}
            queue={songs}
            initialFavorited={favoritedIds.includes(Number(song.id))}
          />
        ))}
      </div>
    </section>
  );
}

function TrendingSection({ songs, favoritedIds = [] }) {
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
    <section className="home-block">
      <div className="home-section-head">
        <div>
          <h2 className="section-title">
            Bảng Xếp Hạng <span className="text-pink">Thịnh Hành</span>
          </h2>
          <p className="home-section-sub">Những ca khúc được nghe nhiều nhất tuần qua</p>
        </div>
        <Link className="home-see-all-link" to="/home/media/trending">
          Xem tất cả →
        </Link>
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
    </section>
  );
}

function ArtistsSection({ artists, followedIds, onToggleFollow }) {
  if (!artists.length) return null;
  const navigate = useNavigate();

  return (
    <section className="home-block">
      <div className="home-section-head">
        <div>
          <h2 className="section-title">
            Nghệ Sĩ <span className="text-pink">Được Theo Dõi Nhiều</span>
          </h2>
          <p className="home-section-sub">Theo dõi nghệ sĩ yêu thích để không bỏ lỡ sản phẩm mới</p>
        </div>
        <Link className="home-see-all-link" to="/artists">
          Xem tất cả →
        </Link>
      </div>
      <div className="home-artists-grid-6">
        {artists.slice(0, 6).map((artist) => {
          const isFollowing = followedIds.has(Number(artist.id));
          return (
            <div
              key={artist.id}
              className="home-artist-card"
              onClick={() => navigate(`/artists/${artist.id}`)}
            >
              <div className="home-artist-avatar-wrap">
                <img
                  src={artist.avatarUrl || '/default_user_image.svg'}
                  alt={artist.name}
                  className="home-artist-avatar"
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.onerror = null;
                    event.currentTarget.src = '/default_user_image.svg';
                  }}
                />
              </div>
              <h3 className="home-artist-name" title={artist.name}>{artist.name}</h3>
              <p className="home-artist-followers">{formatFollowers(artist.followerCount)}</p>
              <button
                type="button"
                className={`home-follow-btn ${isFollowing ? 'is-following' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFollow(artist);
                }}
              >
                {isFollowing ? 'Đang theo dõi' : '+ Theo dõi'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AlbumsSection({ albums, onPlayAlbum }) {
  if (!albums.length) return null;
  const navigate = useNavigate();
  const { currentSong, isPlaying } = usePlayerStore();

  return (
    <section className="home-block">
      <div className="home-section-head">
        <div>
          <h2 className="section-title">
            Album <span className="text-pink">Tuyển Chọn</span>
          </h2>
          <p className="home-section-sub">Nghe trọn vẹn các album & tuyển tập nổi bật</p>
        </div>
        <Link className="home-see-all-link" to="/albums">
          Xem tất cả →
        </Link>
      </div>
      <div className="home-grid-6">
        {albums.slice(0, 6).map((album) => {
          const isThisAlbumPlaying = String(currentSong?.albumId || currentSong?.album_id) === String(album.id) && isPlaying;
          return (
            <div
              key={album.id}
              className="home-album-card"
              onClick={() => navigate(`/albums/${album.id}`)}
            >
              <div className="home-album-cover-wrap">
                <img
                  src={album.cover || '/album.svg'}
                  alt={album.title}
                  className="home-album-cover"
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = '/album.svg';
                  }}
                />
                <button
                  type="button"
                  className={`media-play-hover-btn ${isThisAlbumPlaying ? 'is-playing' : ''}`}
                  onClick={(e) => onPlayAlbum(e, album)}
                  title={isThisAlbumPlaying ? 'Tạm dừng' : `Phát ${album.title}`}
                  aria-label={isThisAlbumPlaying ? 'Tạm dừng' : `Phát ${album.title}`}
                >
                  <img
                    src={isThisAlbumPlaying ? '/Pause.svg' : '/Play.svg'}
                    alt=""
                    style={!isThisAlbumPlaying ? { marginLeft: '2px' } : {}}
                  />
                </button>
              </div>
              <h3 className="home-album-title" title={album.title}>{album.title}</h3>
              <p className="home-album-artist" title={album.artists?.join(', ') || ''}>
                <ArtistLinks artists={album.artistLinks} fallback={album.artists?.join(', ') || 'Nhiều nghệ sĩ'} />
              </p>
              <span className="home-album-meta">
                {album.trackCount > 0 ? `${album.trackCount} bài hát` : 'Album'}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MoodStationsSection({ onPickStation }) {
  return (
    <section className="home-block">
      <div className="home-section-head">
        <div>
          <h2 className="section-title">
            Trạm Cảm Xúc <span className="text-pink">Smart Mood</span>
          </h2>
          <p className="home-section-sub">Chạm để phát ngay luồng nhạc AI theo đúng không khí bạn muốn</p>
        </div>
        <Link className="home-see-all-link" to="/discover">
          Khám phá thêm →
        </Link>
      </div>
      <div className="home-mood-stations-4">
        {MOOD_STATIONS.map((st) => (
          <button
            key={st.code}
            type="button"
            className="home-station-card"
            style={{ background: st.gradient }}
            onClick={() => onPickStation(st.code)}
          >
            <h3 className="home-station-title">{st.title}</h3>
            <p className="home-station-desc">{st.desc}</p>
            <span className="home-station-cta">
              <img src="/Play.svg" alt="" style={{ width: '12px', height: '12px', filter: 'brightness(0) invert(1)' }} />
              Nghe theo tâm trạng
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function GuestCTASection() {
  const navigate = useNavigate();
  return (
    <section className="cta-section">
      <h2 className="cta-title">Trải nghiệm nghe nhạc cá nhân hóa cùng K-Square</h2>
      <p className="cta-description">
        Tạo tài khoản miễn phí để lưu playlist, theo dõi nghệ sĩ yêu thích và để AI Smart Mood học đúng gu nhạc của bạn.
      </p>
      <button className="cta-button" type="button" onClick={() => navigate('/register')}>
        Đăng ký miễn phí ngay
      </button>
    </section>
  );
}

// ==================== MAIN PAGE ====================

function Home() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const smartSectionRef = useRef(null);
  const user = useAuthStore((state) => state.user);
  const { currentSong, isPlaying, playSong, setPlaying } = usePlayerStore();
  const hasPremium = Boolean(user?.isPremium || user?.role === 'ADMIN');

  const cacheKey = `home_data_v2_${user?.id || 'guest'}`;
  const cachedInitial = getCached(cacheKey, 120000);
  const [homeData, setHomeData] = useState(() => cachedInitial?.homeData || EMPTY_HOME_DATA);
  const [recMeta, setRecMeta] = useState(() => cachedInitial?.recMeta || null);
  const [activeMood, setActiveMood] = useState('');
  const [loadingMood, setLoadingMood] = useState(false);
  const [loading, setLoading] = useState(() => !cachedInitial);
  const [error, setError] = useState(null);
  const [favoritedIds, setFavoritedIds] = useState([]);
  const [followedIds, setFollowedIds] = useState(() => new Set());

  useEffect(() => {
    if (user) {
      getFavoriteIds().then((ids) => setFavoritedIds(ids.map(Number))).catch(() => {});
      getFollowedArtistIds().then((ids) => setFollowedIds(new Set(ids.map(Number)))).catch(() => {});
    } else {
      setFavoritedIds([]);
      setFollowedIds(new Set());
    }
  }, [user]);

  const loadHomeData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError(null);

    try {
      const [
        recResult,
        popularResult,
        releasesResult,
        trendingResult,
        artistsResult,
        albumsResult
      ] = await Promise.allSettled([
        listRecommendations({ limit: 6 }),
        listPopularMedia({ limit: 6, mediaType: 'AUDIO' }),
        listMedia({ limit: 6, type: 'AUDIO' }),
        listTrendingMedia({ limit: 8, mediaType: 'AUDIO', window: '7d' }),
        listPublicArtists({ limit: 6, sort: 'popular' }),
        listPublicAlbums({ limit: 6 })
      ]);

      const recPayload = recResult.status === 'fulfilled' ? recResult.value : null;
      const recItems = (recPayload?.items || []).map(normalizeMediaItem);
      const popularItems = (popularResult.status === 'fulfilled' ? popularResult.value?.items || [] : []).map(normalizeMediaItem);
      const releaseItems = (releasesResult.status === 'fulfilled' ? releasesResult.value?.items || [] : []).map(normalizeMediaItem);
      const trendingItems = (trendingResult.status === 'fulfilled' ? trendingResult.value?.items || [] : []).map(normalizeMediaItem);
      const artistItems = (artistsResult.status === 'fulfilled' ? artistsResult.value?.items || [] : []).map(normalizeArtist);
      const albumItems = (albumsResult.status === 'fulfilled' ? albumsResult.value?.items || [] : []).map(normalizeAlbum);

      const topSongs = recItems.length >= 6
        ? recItems.slice(0, 6)
        : [...recItems, ...popularItems.filter((p) => !recItems.some((r) => r.id === p.id))].slice(0, 6);

      const nextRecMeta = recPayload
        ? {
            strategy: recPayload.strategy,
            overrideReason: recPayload.overrideReason,
            targetMood: recPayload.targetMood
          }
        : null;

      const nextHomeData = {
        topSongs,
        newReleases: releaseItems.slice(0, 6),
        trendingSongs: trendingItems.slice(0, 8),
        artists: artistItems.slice(0, 6),
        albums: albumItems.slice(0, 6)
      };

      const failedCritical = [popularResult, releasesResult, trendingResult].filter((r) => r.status === 'rejected');
      if (failedCritical.length === 3 && !topSongs.length) {
        throw new Error('Không thể kết nối đến máy chủ');
      }

      setHomeData(nextHomeData);
      setRecMeta(nextRecMeta);
      setCached(cacheKey, { homeData: nextHomeData, recMeta: nextRecMeta });
    } catch (requestError) {
      if (!silent) {
        setError(requestError.message || 'Không thể tải dữ liệu trang chủ.');
      }
    } finally {
      setLoading(false);
    }
  }, [cacheKey]);

  useEffect(() => {
    const cached = getCached(cacheKey, 120000);
    if (cached) {
      setHomeData(cached.homeData);
      setRecMeta(cached.recMeta);
      setLoading(false);
      loadHomeData({ silent: true });
    } else {
      loadHomeData({ silent: false });
    }
  }, [cacheKey, loadHomeData]);

  const handleSelectMood = async (moodCode) => {
    setActiveMood(moodCode);
    setLoadingMood(true);
    try {
      const payload = await listRecommendations({
        mood: moodCode || undefined,
        limit: 6
      });
      const items = (payload?.items || []).map(normalizeMediaItem);
      setHomeData((prev) => ({ ...prev, topSongs: items.slice(0, 6) }));
      setRecMeta({
        strategy: payload?.strategy,
        overrideReason: payload?.overrideReason,
        targetMood: payload?.targetMood || moodCode || null
      });
    } catch (err) {
      notify(err?.message || 'Không tải được gợi ý theo tâm trạng.', 'error');
    } finally {
      setLoadingMood(false);
    }
  };

  const handlePlayRecommended = () => {
    const playable = (homeData.topSongs || []).filter((t) => !t.isPremium || hasPremium);
    if (!playable.length) {
      navigate('/plans');
      return;
    }
    playSong(playable[0], playable);
  };

  const handlePickStation = async (moodCode) => {
    smartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveMood(moodCode);
    setLoadingMood(true);
    try {
      const payload = await listRecommendations({ mood: moodCode, limit: 8 });
      const items = (payload?.items || []).map(normalizeMediaItem);
      setHomeData((prev) => ({ ...prev, topSongs: items.slice(0, 6) }));
      setRecMeta({
        strategy: payload?.strategy,
        overrideReason: payload?.overrideReason,
        targetMood: payload?.targetMood || moodCode
      });
      const playable = items.filter((t) => !t.isPremium || hasPremium);
      if (playable.length) {
        playSong(playable[0], playable);
      }
    } catch (err) {
      notify(err?.message || 'Không phát được trạm cảm xúc.', 'error');
    } finally {
      setLoadingMood(false);
    }
  };

  const handleToggleFollow = async (artist) => {
    if (!user) {
      navigate('/login');
      return;
    }
    const artistId = Number(artist.id);
    const wasFollowing = followedIds.has(artistId);
    const nextSet = new Set(followedIds);
    if (wasFollowing) nextSet.delete(artistId);
    else nextSet.add(artistId);
    setFollowedIds(nextSet);

    setHomeData((prev) => ({
      ...prev,
      artists: prev.artists.map((a) => (
        Number(a.id) === artistId
          ? { ...a, followerCount: Math.max(0, Number(a.followerCount || 0) + (wasFollowing ? -1 : 1)) }
          : a
      ))
    }));

    try {
      const res = wasFollowing ? await unfollowArtist(artistId) : await followArtist(artistId);
      setHomeData((prev) => ({
        ...prev,
        artists: prev.artists.map((a) => (
          Number(a.id) === artistId ? { ...a, followerCount: res.followerCount } : a
        ))
      }));
      notify(
        wasFollowing ? `Đã bỏ theo dõi ${artist.name}` : `Đang theo dõi ${artist.name}`,
        'success'
      );
    } catch (err) {
      setFollowedIds(followedIds);
      notify(err?.message || 'Không cập nhật được trạng thái theo dõi', 'error');
    }
  };

  const handlePlayAlbum = async (e, album) => {
    e.stopPropagation();
    const isLoaded = String(currentSong?.albumId || currentSong?.album_id) === String(album.id);
    if (isLoaded) {
      setPlaying(!isPlaying);
      return;
    }
    try {
      const rawTracks = await getPublicAlbumTracks(album.id);
      const tracks = (Array.isArray(rawTracks) ? rawTracks : []).map((t) => ({
        ...normalizeMediaItem(t),
        albumId: album.id
      }));
      const playable = tracks.filter((t) => !t.isPremium || hasPremium);
      if (!playable.length) {
        notify('Album này cần gói Premium hoặc chưa có bài khả dụng.', 'info');
        return;
      }
      playSong(playable[0], playable);
    } catch (err) {
      notify(err?.message || 'Không thể phát album này.', 'error');
    }
  };

  const hasContent = useMemo(
    () => Object.values(homeData).some((items) => items.length > 0),
    [homeData]
  );

  return (
    <div className="home-v2-wrapper">
      <HeroSection
        onPlayRecommended={handlePlayRecommended}
        onOpenSmartMood={() => smartSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
        hasRecommended={homeData.topSongs.length > 0}
      />

      {loading && (
        <div className="home-block">
          <div className="home-grid-6">
            {Array(6).fill(0).map((_, idx) => <div key={idx} className="home-card-skeleton" />)}
          </div>
        </div>
      )}

      {!loading && error && !hasContent && (
        <div className="empty-state">
          <h2>Không thể kết nối đến máy chủ</h2>
          <p>{error}</p>
          <button className="btn-view-all" type="button" onClick={() => loadHomeData({ silent: false })}>
            Thử lại
          </button>
        </div>
      )}

      {!loading && hasContent && (
        <>
          <SmartRecommendationSection
            sectionRef={smartSectionRef}
            songs={homeData.topSongs}
            recMeta={recMeta}
            activeMood={activeMood}
            loadingMood={loadingMood}
            favoritedIds={favoritedIds}
            onSelectMood={handleSelectMood}
            onPlayAll={handlePlayRecommended}
          />

          <NewReleasesSection
            songs={homeData.newReleases}
            favoritedIds={favoritedIds}
          />

          <TrendingSection
            songs={homeData.trendingSongs}
            favoritedIds={favoritedIds}
          />

          <ArtistsSection
            artists={homeData.artists}
            followedIds={followedIds}
            onToggleFollow={handleToggleFollow}
          />

          <AlbumsSection
            albums={homeData.albums}
            onPlayAlbum={handlePlayAlbum}
          />

          <MoodStationsSection onPickStation={handlePickStation} />
        </>
      )}

      {!user && <GuestCTASection />}
    </div>
  );
}

export default Home;
