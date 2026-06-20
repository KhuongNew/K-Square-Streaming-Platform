import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  unfavoriteMedia
} from '../services/userLibraryApi';
import { getMediaTimedLyrics } from '../services/mediaApi';
import '../assets/css/MusicPlayer.css';

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}:${secs < 10 ? '0' : ''}${secs}`;
}

function MusicPlayer() {
  const navigate = useNavigate();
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
  const [lyricsLines, setLyricsLines] = useState([]);
  const [lyricsError, setLyricsError] = useState(null);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong?.src) return;

    const fallbackDuration = Number(currentSong.duration_seconds || currentSong.duration || 0);
    setCurrentTime(0);
    setDuration(Number.isFinite(fallbackDuration) ? fallbackDuration : 0);
    audio.src = currentSong.src;
    audio.volume = volume / 100;
    audio.load();
    if (isPlaying) audio.play().catch(() => setPlaying(false));
  }, [currentSong?.src]);

  useEffect(() => {
    let cancelled = false;
    setLyricsLines([]);
    setLyricsError(null);
    if (!currentSong?.id) return undefined;

    getMediaTimedLyrics(currentSong.id)
      .then((lyrics) => {
        if (cancelled) return;
        setLyricsLines(Array.isArray(lyrics?.lines) ? lyrics.lines : []);
      })
      .catch((error) => {
        if (cancelled) return;
        setLyricsError(error?.code || error?.message || 'NO_LYRICS');
      });

    return () => {
      cancelled = true;
    };
  }, [currentSong?.id]);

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
  const currentMs = currentTime * 1000;
  const activeLyricIndex = lyricsLines.findIndex((line) => (
    currentMs >= Number(line.startMs || 0)
    && currentMs < Number(line.endMs || line.startMs || 0)
  ));
  const activeLyric = activeLyricIndex >= 0 ? lyricsLines[activeLyricIndex] : null;

  function syncDuration() {
    const nextDuration = audioRef.current?.duration;
    if (Number.isFinite(nextDuration) && nextDuration > 0) setDuration(nextDuration);
  }

  function handleTimeUpdate() {
    setCurrentTime(audioRef.current?.currentTime || 0);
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
    } catch (error) {
      setIsHearted(!next);
      alert(error.message || 'Khong cap nhat duoc yeu thich');
    }
  }

  async function handleAddToPlaylist() {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(currentSong.id);
      alert(`Da them "${currentSong.title}" vao playlist.`);
    } catch (error) {
      alert(error.message || 'Khong them duoc vao playlist');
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
          <button className="player-action-btn" onClick={handleFavorite} title="Like">
            <img src={isHearted ? '/hearted.svg' : '/heart.svg'} alt="Like" />
          </button>
          <button className="player-action-btn" onClick={handleAddToPlaylist} title="Add to playlist">
            <img src="/AddtoPlaylist.svg" alt="Add to playlist" />
          </button>
        </div>
      </div>

      <div className="player-center">
        <div className="player-controls">
          <button className={`control-btn ${shuffle ? 'active' : ''}`} onClick={toggleShuffle} title="Shuffle">
            <img src="/Shuffle.svg" alt="Shuffle" />
          </button>
          <button className="control-btn" onClick={playPrevious} disabled={!hasPrevious} title="Previous">
            <img src="/SkipBack.svg" alt="Previous" />
          </button>
          <button className="control-btn play-pause-main-btn" onClick={() => setPlaying(!isPlaying)} title="Play/Pause">
            <img src={isPlaying ? '/Pause.svg' : '/Play.svg'} alt="Play/Pause" />
          </button>
          <button className="control-btn" onClick={() => playNext()} disabled={!hasNext} title="Next">
            <img src="/SkipFwd.svg" alt="Next" />
          </button>
          <button className={`control-btn ${repeatMode !== 'off' ? 'active' : ''}`} onClick={toggleRepeatMode} title="Repeat">
            <img src="/Repeat.svg" alt="Repeat" />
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
        <div className="player-lyrics-line" title={lyricsError || undefined}>
          {activeLyric?.text || (lyricsLines.length ? '...' : 'No synced lyrics')}
        </div>
      </div>

      <div className="player-right">
        <button className="utility-btn" onClick={() => navigate(`/media/${currentSong.id}`)} title="Lyrics">
          <img src="/lyric.svg" alt="Lyrics" />
        </button>
        <button className="utility-btn" title="Queue">
          <img src="/playlist.svg" alt="Queue" />
        </button>
        <div className="volume-control-wrapper">
          <button className="utility-btn" onClick={handleToggleMute} title="Mute">
            <img src={isMuted ? '/Mute.svg' : '/Volume.svg'} alt="Volume" />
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
              className="invisible-range-slider"
            />
          </div>
        </div>
        <button className="utility-btn" onClick={() => navigate(`/media/${currentSong.id}`)} title="Open detail">
          <img src="/expand.svg" alt="Expand" />
        </button>
      </div>
    </div>
  );
}

export default MusicPlayer;
