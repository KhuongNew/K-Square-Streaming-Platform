import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from '../components/ToastProvider';
import ArtistLinks from '../components/ArtistLinks';
import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import apiClient, { resolveApiUrl } from '../services/apiClient';
import { normalizeMediaItem } from '../services/catalogApi';
import {
  getMedia,
  getMediaLyrics,
  getMediaTimedLyrics,
  getMediaSubtitles,
  listSimilarMedia
} from '../services/mediaApi';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  followArtist,
  getFavoriteIds,
  getFollowedArtistIds,
  unfavoriteMedia,
  unfollowArtist
} from '../services/userLibraryApi';
import {
  formatDate,
  formatDuration
} from '../utils/formatters';
import {
  findActiveLyricIndex,
  formatLyricTime,
  normalizeLyricLines
} from '../utils/lyricsSync';
import MediaCard from '../components/MediaCard';
import MoodBadge from '../components/smartmood/MoodBadge';
import RecommendationNotice from '../components/smartmood/RecommendationNotice';
import { getMoodMeta, formatPercent, isLowConfidence, MOOD_CONFIDENCE_THRESHOLD } from '../constants/smartMood';
import '../assets/css/MediaDetail.css';
import '../assets/css/smartMood.css';

const USE_MOCK = false;

const MOCK_MEDIA_DETAIL = {
  id: 1,
  title: 'Whatever It Takes',
  description: 'Một bản hit mang đậm phong cách Pop Rock mạnh mẽ, truyền cảm hứng vượt qua giới hạn bản thân.',
  type: 'audio',
  genre: 'Pop Rock',
  isPremium: true,
  duration: '3:39',
  releaseDate: '2017-05-08',
  artists: [{ id: 'a1', name: 'Imagine Dragons' }],
  album: { id: 'al1', title: 'Evolve' },
  trackNumber: 3,
  artist: 'Imagine Dragons',
  cover: 'https://picsum.photos/400/400?random=1',
  image: 'https://picsum.photos/400/400?random=1',
  src: null,
};

const MediaDetail = () => {
  const { id: mediaId } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();

  const { user } = useAuthStore();
  const { currentSong, isPlaying, playbackTime, playSong, requestSeek, setPlaying } = usePlayerStore();

  const [media, setMedia] = useState(null);
  const [lyricsMeta, setLyricsMeta] = useState(null);
  const [subMeta, setSubMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [favoriteCount, setFavoriteCount] = useState(0);
  const lyricsScrollRef = useRef(null);
  const similarSectionRef = useRef(null);
  const [similar, setSimilar] = useState({ status: 'idle', data: null });
  const [followedArtistIds, setFollowedArtistIds] = useState(() => new Set());

  useEffect(() => {
    if (!user) {
      setFollowedArtistIds(new Set());
      return;
    }
    getFollowedArtistIds()
      .then((ids) => setFollowedArtistIds(new Set(ids.map(Number))))
      .catch(() => {});
  }, [user]);

  const handleToggleArtistFollow = async (artist) => {
    if (!user) {
      navigate('/login');
      return;
    }
    const artistId = Number(artist.id);
    const wasFollowing = followedArtistIds.has(artistId);
    const next = new Set(followedArtistIds);
    if (wasFollowing) next.delete(artistId);
    else next.add(artistId);
    setFollowedArtistIds(next);
    try {
      if (wasFollowing) await unfollowArtist(artistId);
      else await followArtist(artistId);
      notify(wasFollowing ? `Đã bỏ theo dõi ${artist.name}` : `Đang theo dõi ${artist.name}`, 'success');
    } catch (err) {
      setFollowedArtistIds(followedArtistIds);
      notify(err?.message || 'Không cập nhật được trạng thái theo dõi', 'error');
    }
  };

  const fetchMediaData = async () => {
    setLoading(true);
    setError(null);

    if (USE_MOCK) {
      setTimeout(() => {
        if (mediaId === '404') {
          setError({ status: 404, message: 'Media không tồn tại' });
        } else {
          setMedia({ ...MOCK_MEDIA_DETAIL, id: Number(mediaId) || MOCK_MEDIA_DETAIL.id });
          setLyricsMeta({ available: true, format: 'lrc' });
          setSubMeta({ available: false });
        }
        setLoading(false);
      }, 500);
      return;
    }

    try {
      const mediaItem = await getMedia(mediaId);
      const normalized = normalizeMediaItem(mediaItem);
      setMedia({
        ...mediaItem,
        ...normalized,
        cover: normalized.image,
        image: normalized.image,
        type: normalized.type,
        genre: normalized.genre,
        duration: formatDuration(Number(mediaItem.duration_seconds || normalized.duration || 0)),
        releaseDate: mediaItem.release_date ? formatDate(mediaItem.release_date) : 'Unknown',
        isPremium: normalized.isPremium,
        album: mediaItem.album_id
          ? { id: mediaItem.album_id, title: mediaItem.album_title || mediaItem.album_name || 'Album' }
          : null
      });

      try {
        const lyricsData = await getMediaTimedLyrics(mediaId).catch(() => getMediaLyrics(mediaId));
        if (lyricsData) setLyricsMeta(lyricsData);
      } catch {
        // Lyrics optional
      }

      getMediaSubtitles(mediaId)
        .then((data) => setSubMeta(data))
        .catch(() => {});

    } catch (err) {
      const status = err.status || 500;
      if (status === 401) { navigate('/login'); return; }
      if (status === 403) { navigate('/plans'); return; }
      setError({ status, message: status === 404 ? 'Bài hát không tồn tại.' : 'Không thể kết nối đến máy chủ.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSimilar({ status: 'loading', data: null });
    fetchMediaData();
    let cancelled = false;
    if (mediaId) {
      listSimilarMedia(mediaId, { limit: 7 })
        .then((data) => {
          if (!cancelled) setSimilar({ status: 'done', data });
        })
        .catch(() => {
          if (!cancelled) setSimilar({ status: 'idle', data: null });
        });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaId]);

  const isThisTrackLoaded = currentSong !== null && Number(currentSong.id) === Number(media?.id);
  const isThisTrackPlaying = isThisTrackLoaded && isPlaying;
  const lyricsLines = useMemo(() => normalizeLyricLines(lyricsMeta), [lyricsMeta]);
  const activeLineRef = useRef(null);
  const currentMs = isThisTrackLoaded ? playbackTime * 1000 : 0;
  const activeLyricIndex = useMemo(
    () => (isThisTrackLoaded ? findActiveLyricIndex(lyricsLines, currentMs) : -1),
    [isThisTrackLoaded, lyricsLines, currentMs]
  );
  const hasTimedLyrics = lyricsLines.length > 0;

  useEffect(() => {
    setFavoriteCount(Number(media?.favorite_count ?? media?.favoriteCount ?? 0));
  }, [media?.id, media?.favorite_count, media?.favoriteCount]);

  useEffect(() => {
    if (!user || !mediaId) {
      setIsFavorite(false);
      return undefined;
    }
    let cancelled = false;
    getFavoriteIds()
      .then((ids) => {
        if (cancelled) return;
        const matched = Array.isArray(ids) && ids.some((id) => String(id) === String(mediaId));
        setIsFavorite(matched);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, mediaId]);

  useEffect(() => {
    if (activeLyricIndex < 0 || !activeLineRef.current || !lyricsScrollRef.current) return;
    const container = lyricsScrollRef.current;
    const lineEl = activeLineRef.current;
    const targetTop = lineEl.offsetTop - container.clientHeight * 0.42 + lineEl.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth'
    });
  }, [activeLyricIndex]);

  const handleLyricLineClick = async (line) => {
    const targetSec = Math.max(0, line.startMs / 1000);
    if (!isThisTrackLoaded) {
      await handlePlayback();
      setTimeout(() => requestSeek(targetSec), 250);
    } else {
      requestSeek(targetSec);
      if (!isPlaying) setPlaying(true);
    }
  };

  const handlePlayback = async () => {
    if (!media) return;

    if (isThisTrackLoaded) {
      setPlaying(!isPlaying);
      return;
    }

    if (media.isPremium) {
      if (!user) {
        navigate('/login', { state: { message: 'Vui lòng đăng nhập để nghe nhạc Premium' } });
        return;
      }
      const hasPremiumAccess = user.isPremium || user.role === 'ADMIN';
      if (!hasPremiumAccess) {
        navigate('/plans', { state: { message: 'Nâng cấp Premium để nghe bài hát này' } });
        return;
      }
    }

    let playbackSrc = media.src;
    const isPremiumItem = media.isPremium || media.access_tier === 'PREMIUM';

    if (!USE_MOCK) {
      try {
        const response = await apiClient.get(`/api/media/${mediaId}/playback`);
        const playbackData = response.data.data || response.data;
        playbackSrc = playbackData.url || playbackData.src || playbackData.streamUrl || null;
      } catch (requestError) {
        if (requestError.status === 401) { navigate('/login'); return; }
        if (requestError.status === 403) { navigate('/plans'); return; }
        if (requestError.status === 404) { setError({ status: 404, message: 'File không tồn tại.' }); return; }
        setError({ status: requestError.status || 500, message: 'Không thể kết nối đến máy chủ.' });
        return;
      }
    }

    const songForPlayer = {
      id: media.id,
      title: media.title,
      artist: media.artist || media.artist_names || (media.artists?.map(a => a.name).join(', ')) || 'Unknown Artist',
      image: media.image || resolveApiUrl(media.cover_url) || '/album.svg',
      cover: media.cover || media.image || resolveApiUrl(media.cover_url) || '/album.svg',
      src: resolveApiUrl(playbackSrc || media.stream_url || `/api/media/${mediaId}/stream`),
      isPremium: isPremiumItem,
    };

    playSong(songForPlayer);
  };

  const toggleFavorite = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !isFavorite;
    setIsFavorite(next);
    setFavoriteCount((c) => Math.max(0, c + (next ? 1 : -1)));
    try {
      const res = next ? await favoriteMedia(media.id) : await unfavoriteMedia(media.id);
      if (res && typeof res.favoriteCount === 'number') setFavoriteCount(res.favoriteCount);
      notify(next ? 'Đã thêm vào yêu thích' : 'Đã bỏ khỏi yêu thích', 'success');
    } catch (err) {
      setIsFavorite(!next);
      setFavoriteCount((c) => Math.max(0, c + (next ? -1 : 1)));
      notify(err.message || 'Không cập nhật được yêu thích', 'error');
    }
  };

  const handleFindSimilar = async () => {
    if (similar.status === 'done' && similarSectionRef.current) {
      similarSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setSimilar({ status: 'loading', data: null });
    try {
      const data = await listSimilarMedia(media.id, { limit: 7 });
      setSimilar({ status: 'done', data });
      setTimeout(() => {
        similarSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } catch (err) {
      setSimilar({ status: 'idle', data: null });
      notify(err.message || 'Không tìm được bài tương đồng', 'error');
    }
  };

  const handleAddPlaylist = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(media.id);
      notify(`Đã thêm "${media.title}" vào playlist.`, 'success');
    } catch (err) {
      notify(err.message || 'Không thêm được vào playlist', 'error');
    }
  };

  if (loading) {
    return (
      <div className="media-detail-page">
        <LoadingState label="Đang tải thông tin bài hát..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="media-detail-page">
        <ErrorState error={error} onRetry={fetchMediaData} />
      </div>
    );
  }

  if (!media) return null;

  return (
    <div className="media-detail-page">
      <section className="media-detail-container">
        <div className="media-cover-wrapper">
          <img
            src={media.cover}
            alt={media.title}
            className="media-cover-img"
            onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
          />
        </div>

        <div className="media-meta-info">
          <div className="media-badges">
            <span className={`badge-status ${media.isPremium ? 'premium' : 'free'}`}>
              {media.isPremium ? 'Premium' : 'Free'}
            </span>
            <span className="media-type-genre">
              {media.type} • {media.genre}
            </span>
          </div>

          <h1 className="media-title">{media.title}</h1>
          <p className="media-desc">{media.description}</p>

          <div className="media-actions">
            <button type="button" onClick={handlePlayback} className="btn-play">
              <img src={isThisTrackPlaying ? '/Pause.svg' : '/Play.svg'} alt="" className="btn-inline-icon" />
              {isThisTrackPlaying ? 'Tạm dừng' : 'Phát nhạc'}
            </button>

            <button
              type="button"
              onClick={toggleFavorite}
              title={isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}
              aria-label={isFavorite ? 'Bỏ yêu thích' : 'Yêu thích'}
              className="btn-fav"
              style={{ width: 'auto', padding: '0 14px', gap: '6px', borderRadius: '999px' }}
            >
              <img src={isFavorite ? '/hearted.svg' : '/heart.svg'} alt="" />
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#fff' }}>
                {favoriteCount.toLocaleString('vi-VN')}
              </span>
            </button>

            <button type="button" onClick={handleAddPlaylist} className="btn-outline-rounded">
              + Thêm Playlist
            </button>

            {media.isPremium && (!user || (!user.isPremium && user.role !== 'ADMIN')) && (
              <button type="button" onClick={() => navigate('/plans')} className="btn-premium-link">
                Xem gói Premium
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="media-content-layout">
        <div className="media-sidebar">
          <div className="sidebar-card">
            <h3>Thông tin <span className="text-pink">Chi tiết</span></h3>
            <ul className="info-list">
              <li><strong>Thời lượng:</strong> {media.duration}</li>
              <li><strong>Phát hành:</strong> {media.releaseDate}</li>
              {media.trackNumber && (
                <li><strong>Track:</strong> {media.trackNumber}</li>
              )}
              <li><strong>Thể loại:</strong> {media.genre}</li>
              <li><strong>Lượt yêu thích:</strong> ♥ {favoriteCount.toLocaleString('vi-VN')}</li>
            </ul>
          </div>

          {media.artistLinks?.length > 0 && (
            <div className="sidebar-card">
              <h3>Nghệ sĩ</h3>
              <div className="media-artists-grid">
                {media.artistLinks.map((artist, idx) => {
                  const isFol = artist.id ? followedArtistIds.has(Number(artist.id)) : false;
                  return (
                    <div key={artist.id ? `artist-${artist.id}-${idx}` : `artist-name-${idx}`} className="media-artist-card">
                      {artist.id ? (
                        <Link
                          to={`/artists/${artist.id}`}
                          className="media-artist-link-block"
                          title={`Xem trang nghệ sĩ ${artist.name}`}
                        >
                          <div className="media-artist-avatar-wrap">
                            <img
                              src={resolveApiUrl(`/api/media/artists/${artist.id}/avatar`)}
                              alt={artist.name}
                              className="media-artist-avatar"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = '/default_user_image.svg';
                              }}
                            />
                          </div>
                          <span className="media-artist-name">{artist.name}</span>
                        </Link>
                      ) : (
                        <div className="media-artist-link-block">
                          <div className="media-artist-avatar-wrap">
                            <img src="/default_user_image.svg" alt={artist.name} className="media-artist-avatar" />
                          </div>
                          <span className="media-artist-name">{artist.name}</span>
                        </div>
                      )}
                      {artist.id && (
                        <button
                          type="button"
                          className={`home-follow-btn ${isFol ? 'is-following' : ''}`}
                          style={{ marginTop: '6px', padding: '4px 12px', fontSize: '11.5px' }}
                          onClick={() => handleToggleArtistFollow(artist)}
                        >
                          {isFol ? 'Đang theo dõi' : 'Theo dõi'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="sidebar-card sm-detail-card">
            <h3>Smart <span className="text-pink">Mood AI</span></h3>
            {getMoodMeta(media.mood_label) ? (
              <>
                <div className="sm-detail-row">
                  <MoodBadge mood={media.mood_label} confidence={media.mood_confidence} showConfidence size="md" />
                </div>
                <p className="sm-detail-muted">
                  {getMoodMeta(media.mood_label).hint || getMoodMeta(media.mood_label).label}
                </p>
                {Number.isFinite(Number(media.mood_confidence)) && (
                  <div className="sm-conf-meter" style={{ '--mood-color': getMoodMeta(media.mood_label).color }}>
                    <div className="sm-conf-meter__head">
                      <span>Độ tin cậy phân loại AI</span>
                      <strong>{formatPercent(media.mood_confidence)}</strong>
                    </div>
                    <div className="sm-conf-meter__bar">
                      <div
                        className="sm-conf-meter__fill"
                        style={{ width: `${Math.min(100, Math.max(5, Math.round(Number(media.mood_confidence) * 100)))}%` }}
                      />
                    </div>
                  </div>
                )}
                {isLowConfidence(media.mood_confidence) && (
                  <p className="sm-detail-warn">
                    Độ tin cậy {formatPercent(media.mood_confidence)} thấp hơn ngưỡng {formatPercent(MOOD_CONFIDENCE_THRESHOLD)}:
                    nhãn chỉ mang tính tham khảo.
                  </p>
                )}
                <button type="button" className="btn-outline-rounded sm-similar__btn" onClick={handleFindSimilar} disabled={similar.status === 'loading'}>
                  {similar.status === 'loading' ? 'AI đang tìm bài cùng tâm trạng…' : 'Tìm bài hát tương đồng'}
                </button>
              </>
            ) : (
              <>
                <p className="sm-detail-muted">Bài hát này chưa được AI phân tích tâm trạng.</p>
                <button type="button" className="btn-outline-rounded sm-similar__btn" onClick={handleFindSimilar} disabled={similar.status === 'loading'}>
                  {similar.status === 'loading' ? 'AI đang tìm…' : 'Tìm bài hát tương đồng'}
                </button>
              </>
            )}
          </div>

          {media.album && (
            <div className="sidebar-card">
              <h3>Liên kết <span className="text-pink">Nổi bật</span></h3>
              <div className="link-list">
                <Link to={`/albums/${media.album.id}`} className="highlight-link">
                  <img src="/album.svg" alt="" className="btn-inline-icon" />
                  Xem Album: {media.album.title}
                </Link>
              </div>
            </div>
          )}
        </div>

        <div className="lyrics-container">
          <h3>Lời bài hát <span className="text-pink">&amp; Sub</span></h3>
          {hasTimedLyrics ? (
            <div className="lyrics-box lyrics-box--synced">
              <div className="lyrics-toolbar">
                <div>
                  <span className="lyrics-mode">Synced lyrics</span>
                  <p>{isThisTrackLoaded ? 'Bấm vào bất kỳ câu nào để tua nhanh đến đoạn đó' : 'Bấm phát nhạc hoặc bấm vào lời để chạy theo thời gian'}</p>
                </div>
                {subMeta?.available && <span className="sub-pill">Sub available</span>}
              </div>
              <div className="lyrics-scroll" ref={lyricsScrollRef} aria-label="Synced lyrics">
                {lyricsLines.map((line, index) => {
                  const isActive = index === activeLyricIndex;
                  const isPast = activeLyricIndex >= 0 && index < activeLyricIndex;
                  return (
                    <button
                      key={`${line.startMs}-${line.index}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      className={`lyric-line ${isActive ? 'active' : ''} ${isPast ? 'past' : ''}`}
                      onClick={() => handleLyricLineClick(line)}
                    >
                      <span className="lyric-time">{formatLyricTime(line.startMs)}</span>
                      <span className="lyric-text">{line.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="lyrics-box">
              <img src="/lyric.svg" alt="" className="lyrics-icon-img" />
              <p className="lyrics-status">
                {lyricsMeta?.available ? 'Lyrics chưa có dữ liệu timestamp để đồng bộ.' : 'Bài hát này hiện chưa có lời.'}
              </p>
              {subMeta?.available && (
                <p className="sub-status">Có hỗ trợ phụ đề kèm theo.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {similar.status === 'done' && (
        <section className="sm-similar" ref={similarSectionRef}>
          <h3 className="section-title">Bài hát <span className="text-pink">Tương đồng</span></h3>
          <RecommendationNotice
            strategy={similar.data?.strategy}
            overrideReason={similar.data?.overrideReason}
            targetMood={similar.data?.targetMood}
          />
          {(similar.data?.items || []).filter((x) => Number(x.id) !== Number(media.id)).length === 0 ? (
            <p className="sm-detail-muted">Chưa có bài tương đồng.</p>
          ) : (
            <div className="home-grid-6">
              {similar.data.items.filter((x) => Number(x.id) !== Number(media.id)).slice(0, 6).map((item) => (
                <MediaCard
                  key={item.id}
                  media={item}
                  queue={similar.data.items}
                  recommendation={{
                    strategy: similar.data.strategy,
                    moodContext: similar.data.targetMood || item.mood_label
                  }}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default MediaDetail;
