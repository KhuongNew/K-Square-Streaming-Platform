import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import { useToast } from './ToastProvider';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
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
  const {
    currentSong,
    currentIndex,
    isPlaying,
    playNext,
    playPrevious,
    queue,
    repeatMode,
    setPlaying,
    setPlaybackPosition,
    shuffle,
    toggleRepeatMode,
    toggleShuffle
  } = usePlayerStore();

  const audioRef = useRef(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(70);
  const [prevVolume, setPrevVolume] = useState(70);
  const [isMuted, setIsMuted] = useState(false);
  const [isHearted, setIsHearted] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong?.src) return;

    const fallbackDuration = Number(currentSong.duration_seconds || currentSong.duration || 0);
    setCurrentTime(0);
    setDuration(Number.isFinite(fallbackDuration) ? fallbackDuration : 0);
    setPlaybackPosition(0, Number.isFinite(fallbackDuration) ? fallbackDuration : 0);
    audio.src = currentSong.src;
    audio.volume = volume / 100;
    audio.load();
    if (isPlaying) audio.play().catch(() => setPlaying(false));
  }, [currentSong?.src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    if (isPlaying) {
      audio.play().catch(() => setPlaying(false));
    } else {
      audio.pause();
    }
  }, [currentSong, isPlaying, setPlaying]);

  if (!currentSong) return null;

  const hasNext = queue.length > 1 && (shuffle || repeatMode === 'all' || currentIndex < queue.length - 1);
  const hasPrevious = queue.length > 1 && currentIndex > 0;
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const songImage = currentSong.image || currentSong.cover || '/album.svg';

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
    try {
      if (next) await favoriteMedia(currentSong.id);
      else await unfavoriteMedia(currentSong.id);
      notify(next ? 'Đã thêm vào yêu thích' : 'Đã bỏ khỏi yêu thích', 'success');
    } catch (error) {
      setIsHearted(!next);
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
          onError={(event) => { event.currentTarget.src = '/album.svg'; }}
        />
        <div className="player-song-details">
          <h4 className="player-song-title">{currentSong.title}</h4>
          <p className="player-song-artist">{currentSong.artist || 'Unknown Artist'}</p>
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
          <button type="button" className={`control-btn ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Trộn bài" aria-label="Trộn bài">
            <img src="/Shuffle.svg" alt="" />
          </button>
          <button type="button" className="control-btn" onClick={playPrevious} disabled={!hasPrevious} title="Bài trước" aria-label="Bài trước">
            <img src="/SkipBack.svg" alt="" />
          </button>
          <button type="button" className="control-btn play-pause-main-btn" onClick={() => setPlaying(!isPlaying)} title={isPlaying ? 'Tạm dừng' : 'Phát'} aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}>
            <img src={isPlaying ? '/Pause.svg' : '/Play.svg'} alt="" />
          </button>
          <button type="button" className="control-btn" onClick={() => playNext()} disabled={!hasNext} title="Bài tiếp" aria-label="Bài tiếp">
            <img src="/SkipFwd.svg" alt="" />
          </button>
          <button type="button" className={`control-btn ${repeatMode !== 'off' ? 'active' : ''}`} onClick={toggleRepeatMode} title="Lặp lại" aria-label="Lặp lại">
            <img src="/Repeat.svg" alt="" />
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
        <button type="button" className="utility-btn" onClick={() => navigate(`/media/${currentSong.id}`)} title="Lời bài hát" aria-label="Lời bài hát">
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
        <button type="button" className="utility-btn" onClick={() => navigate(`/media/${currentSong.id}`)} title="Mở trang chi tiết" aria-label="Mở trang chi tiết">
          <img src="/expand.svg" alt="" />
        </button>
      </div>
    </div>
  );
}

export default MusicPlayer;
