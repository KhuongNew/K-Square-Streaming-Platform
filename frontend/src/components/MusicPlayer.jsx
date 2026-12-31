import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from './ToastProvider';
import ArtistLinks from './ArtistLinks';
import FullscreenPlayer from './FullscreenPlayer';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  getFavoriteIds,
  recordPlayHistory,
  unfavoriteMedia
} from '../services/userLibraryApi';
import '../assets/css/MusicPlayer.css';

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}:${secs < 10 ? '0' : ''}${secs}`;
}

function MusicPlayer() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const {
    currentSong,
    currentIndex,
    isFullscreen,
    isPlaying,
    playNext,
    playPrevious,
    queue,
    repeatMode,
    seekRequest,
    clearSeekRequest,
    setFullscreen,
    setPlaying,
    setPlaybackPosition,
    shuffle,
    toggleFullscreen,
    toggleRepeatMode,
    toggleShuffle
  } = usePlayerStore();

  const audioRef = useRef(null);
  const blobUrlRef = useRef(null);
  const isLoadingSourceRef = useRef(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(70);
  const [prevVolume, setPrevVolume] = useState(70);
  const [isMuted, setIsMuted] = useState(false);
  const [isHearted, setIsHearted] = useState(false);
  const [favoriteCount, setFavoriteCount] = useState(0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong?.src) return undefined;

    const controller = new AbortController();
    const fallbackDuration = Number(currentSong.duration_seconds || currentSong.duration || 0);
    setCurrentTime(0);
    setDuration(Number.isFinite(fallbackDuration) ? fallbackDuration : 0);
    setPlaybackPosition(0, Number.isFinite(fallbackDuration) ? fallbackDuration : 0);

    const revokePreviousBlob = () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };

    const requiresAuthStream = Boolean(
      currentSong.isPremium || currentSong.access_tier === 'PREMIUM'
    );

    const loadSource = async () => {
      revokePreviousBlob();
      isLoadingSourceRef.current = true;
      try {
        if (requiresAuthStream) {
          const token = accessToken || useAuthStore.getState().accessToken;
          if (!token) {
            notify('Vui lòng đăng nhập tài khoản Premium để phát bài hát này.', 'error');
            setPlaying(false);
            return;
          }
          const response = await fetch(currentSong.src, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal
          });
          if (!response.ok) {
            if (response.status === 401) {
              notify('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'error');
            } else if (response.status === 403) {
              notify('Tài khoản của bạn cần gói Premium để phát bài hát này.', 'error');
            } else {
              notify(`Không thể tải nhạc (mã lỗi ${response.status}).`, 'error');
            }
            setPlaying(false);
            return;
          }
          const blob = await response.blob();
          if (controller.signal.aborted) return;
          const nextBlobUrl = URL.createObjectURL(blob);
          blobUrlRef.current = nextBlobUrl;
          audio.src = nextBlobUrl;
        } else {
          audio.src = currentSong.src;
        }

        audio.volume = volume / 100;
        audio.load();
        if (usePlayerStore.getState().isPlaying) {
          audio.play().catch(() => setPlaying(false));
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          notify('Không thể phát bài hát này. Vui lòng thử lại.', 'error');
          setPlaying(false);
        }
      } finally {
        isLoadingSourceRef.current = false;
      }
    };

    loadSource();

    return () => {
      controller.abort();
      revokePreviousBlob();
    };
  }, [currentSong?.src, currentSong?.isPremium, currentSong?.access_tier, accessToken]);

  useEffect(() => {
    setFavoriteCount(Number(currentSong?.favoriteCount ?? currentSong?.favorite_count ?? 0));
    if (!user || !currentSong?.id) {
      setIsHearted(false);
      return undefined;
    }
    recordPlayHistory(currentSong.id).catch(() => {});
    let cancelled = false;
    getFavoriteIds()
      .then((ids) => {
        if (cancelled) return;
        const matched = Array.isArray(ids) && ids.some((id) => String(id) === String(currentSong.id));
        setIsHearted(matched);
      })
      .catch(() => {
        if (!cancelled) setIsHearted(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, currentSong?.id]);

  useEffect(() => {
    if (!seekRequest || !audioRef.current) return;
    const targetTime = Math.max(0, Math.min(seekRequest.time, duration || seekRequest.time));
    audioRef.current.currentTime = targetTime;
    setCurrentTime(targetTime);
    setPlaybackPosition(targetTime, duration);
    clearSeekRequest();
  }, [seekRequest, duration, setPlaybackPosition, clearSeekRequest]);

  useEffect(() => {
    if (!isPlaying || !currentSong) return undefined;
    let rafId = 0;
    let lastEmit = 0;
    const tick = (now) => {
      if (audioRef.current && now - lastEmit >= 60) {
        lastEmit = now;
        const nextTime = audioRef.current.currentTime || 0;
        const nextDuration = Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0
          ? audioRef.current.duration
          : duration;
        setCurrentTime(nextTime);
        setPlaybackPosition(nextTime, nextDuration);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, currentSong, duration, setPlaybackPosition]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    if (isLoadingSourceRef.current) return;
    if (isPlaying) {
      if (audio.src) {
        audio.play().catch(() => setPlaying(false));
      }
    } else {
      audio.pause();
    }
  }, [currentSong, isPlaying, setPlaying]);

  if (!currentSong) return null;

  const hasNext = queue.length > 1 && (shuffle || repeatMode === 'all' || currentIndex < queue.length - 1);
  const hasPrevious = currentTime > 3 || (queue.length > 1 && (repeatMode === 'all' || currentIndex > 0));
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const songImage = currentSong.image || currentSong.cover || '/album.svg';

  function handleSkipPrevious() {
    if (audioRef.current && currentTime > 3) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      setPlaybackPosition(0, duration);
      return;
    }
    playPrevious();
  }

  function handleOpenDetailPage() {
    if (isFullscreen) setFullscreen(false);
    navigate(`/media/${currentSong.id}`);
  }

  function syncDuration() {
    const nextDuration = audioRef.current?.duration;
    if (Number.isFinite(nextDuration) && nextDuration > 0) {
      setDuration(nextDuration);
      setPlaybackPosition(audioRef.current?.currentTime || 0, nextDuration);
    }
  }

  function handleTimeUpdate() {
    const nextTime = audioRef.current?.currentTime || 0;
    setCurrentTime(nextTime);
    setPlaybackPosition(nextTime, duration);
  }

  function handleEnded() {
    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      setPlaying(true);
      audioRef.current.play().catch(() => setPlaying(false));
      return;
    }
    playNext({ fromEnded: true });
  }

  function handleProgressChange(event) {
    const nextTime = Number(event.target.value);
    if (audioRef.current) audioRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
    setPlaybackPosition(nextTime, duration);
  }

  function handleVolumeChange(event) {
    const nextVolume = Number(event.target.value);
    setVolume(nextVolume);
    setIsMuted(nextVolume === 0);
    if (audioRef.current) audioRef.current.volume = nextVolume / 100;
  }

  function handleToggleMute() {
    if (isMuted) {
      const restored = prevVolume || 50;
      setVolume(restored);
      setIsMuted(false);
      if (audioRef.current) audioRef.current.volume = restored / 100;
    } else {
      setPrevVolume(volume);
      setVolume(0);
      setIsMuted(true);
      if (audioRef.current) audioRef.current.volume = 0;
    }
  }

  async function handleFavorite() {
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !isHearted;
    setIsHearted(next);
    setFavoriteCount((c) => Math.max(0, c + (next ? 1 : -1)));
    try {
      const res = next ? await favoriteMedia(currentSong.id) : await unfavoriteMedia(currentSong.id);
      if (res && typeof res.favoriteCount === 'number') setFavoriteCount(res.favoriteCount);
      notify(next ? 'Đã thêm vào yêu thích' : 'Đã bỏ khỏi yêu thích', 'success');
    } catch (error) {
      setIsHearted(!next);
      setFavoriteCount((c) => Math.max(0, c + (next ? -1 : 1)));
      notify(error.message || 'Không cập nhật được yêu thích', 'error');
    }
  }

  async function handleAddToPlaylist() {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(currentSong.id);
      notify(`Đã thêm "${currentSong.title}" vào playlist.`, 'success');
    } catch (error) {
      notify(error.message || 'Không thêm được vào playlist', 'error');
    }
  }

  return (
    <>
      {isFullscreen && (
        <FullscreenPlayer
          isHearted={isHearted}
          favoriteCount={favoriteCount}
          onToggleFavorite={handleFavorite}
          onAddToPlaylist={handleAddToPlaylist}
          onClose={() => setFullscreen(false)}
        />
      )}

      <div className="fixed-music-player">
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={syncDuration}
        onDurationChange={syncDuration}
        onEnded={handleEnded}
      />

      <div className="player-left">
        <img
          src={songImage}
          alt={currentSong.title}
          className="player-song-cover"
          style={{ cursor: 'pointer' }}
          onClick={handleOpenDetailPage}
          title="Mở trang chi tiết bài hát"
          onError={(event) => { event.currentTarget.src = '/album.svg'; }}
        />
        <div className="player-song-details">
          <h4
            className="player-song-title"
            style={{ cursor: 'pointer' }}
            onClick={handleOpenDetailPage}
            title="Mở trang chi tiết bài hát"
          >
            {currentSong.title}
          </h4>
          <p className="player-song-artist" onClick={() => { if (isFullscreen) setFullscreen(false); }}>
            <ArtistLinks artists={currentSong.artistLinks} fallback={currentSong.artist || 'Unknown Artist'} />
          </p>
        </div>
        <div className="player-song-actions-vertical">
          <button type="button" className="player-action-btn" onClick={handleFavorite} title="Yêu thích" aria-label="Yêu thích">
            <img src={isHearted ? '/hearted.svg' : '/heart.svg'} alt="" />
          </button>
          <button type="button" className="player-action-btn" onClick={handleAddToPlaylist} title="Thêm vào playlist" aria-label="Thêm vào playlist">
            <img src="/AddtoPlaylist.svg" alt="" />
          </button>
        </div>
      </div>

      <div className="player-center">
        <div className="player-controls">
          <button
            type="button"
            className={`control-btn ${shuffle ? 'active' : ''}`}
            onClick={toggleShuffle}
            title={shuffle ? 'Tắt trộn bài' : 'Trộn bài'}
            aria-label={shuffle ? 'Tắt trộn bài' : 'Trộn bài'}
          >
            <img src="/Shuffle.svg" alt="" />
            {shuffle && <span className="control-active-dot" aria-hidden="true" />}
          </button>
          <button type="button" className="control-btn" onClick={handleSkipPrevious} disabled={!hasPrevious} title="Bài trước" aria-label="Bài trước">
            <img src="/SkipBack.svg" alt="" />
          </button>
          <button type="button" className="control-btn play-pause-main-btn" onClick={() => setPlaying(!isPlaying)} title={isPlaying ? 'Tạm dừng' : 'Phát'} aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}>
            <img src={isPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
          </button>
          <button type="button" className="control-btn" onClick={() => playNext()} disabled={!hasNext} title="Bài tiếp" aria-label="Bài tiếp">
            <img src="/SkipFwd.svg" alt="" />
          </button>
          <button
            type="button"
            className={`control-btn ${repeatMode !== 'off' ? 'active' : ''}`}
            onClick={toggleRepeatMode}
            title={
              repeatMode === 'off'
                ? 'Tắt lặp lại (bấm để lặp cả danh sách)'
                : repeatMode === 'all'
                  ? 'Đang lặp lại cả danh sách (bấm để lặp 1 bài)'
                  : 'Đang lặp lại 1 bài (bấm để tắt lặp lại)'
            }
            aria-label={
              repeatMode === 'off'
                ? 'Tắt lặp lại'
                : repeatMode === 'all'
                  ? 'Lặp lại cả danh sách'
                  : 'Lặp lại 1 bài'
            }
          >
            <img src="/Repeat.svg" alt="" />
            {repeatMode === 'all' && <span className="control-active-dot" aria-hidden="true" />}
            {repeatMode === 'one' && <span className="repeat-one">1</span>}
          </button>
        </div>

        <div className="player-timeline">
          <span className="time-text">{formatTime(currentTime)}</span>
          <div className="slider-container-wrapper">
            <div className="custom-slider-track">
              <div className="slider-fill-active" style={{ width: `${progressPercent}%` }} />
            </div>
            <input
              type="range"
              min="0"
              max={duration || 100}
              value={Math.min(currentTime, duration || 100)}
              onChange={handleProgressChange}
              className="invisible-range-slider"
            />
          </div>
          <span className="time-text">{formatTime(duration)}</span>
        </div>
      </div>

      <div className="player-right">
        <button type="button" className="utility-btn" onClick={handleOpenDetailPage} title="Trang chi tiết & Lời bài hát" aria-label="Trang chi tiết & Lời bài hát">
          <img src="/lyric.svg" alt="" />
        </button>
        <div className="volume-control-wrapper">
          <button type="button" className="utility-btn" onClick={handleToggleMute} title={isMuted ? 'Bật tiếng' : 'Tắt tiếng'} aria-label={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}>
            <img src={isMuted ? '/Mute.svg' : '/Volume.svg'} alt="" />
          </button>
          <div className="slider-container-wrapper volume-slider-width">
            <div className="custom-slider-track">
              <div className="slider-fill-active" style={{ width: `${volume}%` }} />
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={volume}
              onChange={handleVolumeChange}
              aria-label="Âm lượng"
              className="invisible-range-slider"
            />
          </div>
        </div>
        <button
          type="button"
          className={`utility-btn ${isFullscreen ? 'active' : ''}`}
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Thu gọn toàn màn hình' : 'Toàn màn hình'}
          aria-label={isFullscreen ? 'Thu gọn toàn màn hình' : 'Toàn màn hình'}
        >
          <img src="/expand.svg" alt="" />
        </button>
      </div>
      </div>
    </>
  );
}

export default MusicPlayer;
