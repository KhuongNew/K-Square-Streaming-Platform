import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import usePlayerStore from '../store/usePlayerStore';
import {
  addMediaToDefaultPlaylist,
  favoriteMedia,
  unfavoriteMedia
} from '../services/userLibraryApi';
import '../assets/css/MusicPlayer.css';

/**
 * MusicPlayer với HTTP Range seek và các tính năng nâng cao
 *
 * Cách hoạt động:
 *  - Dùng MediaSource API + fetch với header "Range: bytes=X-" để seek chính xác
 *    mà không cần tải lại toàn bộ file từ đầu.
 *  - Nếu server không hỗ trợ Range (không trả 206), tự động fallback về
 *    phương pháp gán src trực tiếp (hành vi cũ).
 *  - Khi src thay đổi (bài mới), MediaSource instance cũ bị huỷ và tạo mới.
 *  - Tooltip hiển thị tên chức năng tiếng Việt khi hover
 *  - Expand button dẫn tới trang MediaDetail
 *  - Add to playlist mở modal để chọn playlist hoặc tạo mới
 */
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

  const audioRef        = useRef(null);
  const mediaSourceRef  = useRef(null);
  const sourceBufferRef = useRef(null);
  const abortCtrlRef    = useRef(null);
  const rangeSupported  = useRef(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration,    setDuration]    = useState(0);
  const [volume,      setVolume]      = useState(70);
  const [prevVolume,  setPrevVolume]  = useState(70);
  const [isMuted,     setIsMuted]     = useState(false);
  const [isHearted,   setIsHearted]   = useState(false);

  // State cho Add to Playlist modal
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);
  const [userPlaylists, setUserPlaylists] = useState([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [isLoadingPlaylists, setIsLoadingPlaylists] = useState(false);

  // ── Huỷ mọi fetch đang chạy và đóng MediaSource cũ ──────────────────────
  const teardown = useCallback(() => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }
    sourceBufferRef.current = null;
    if (mediaSourceRef.current && mediaSourceRef.current.readyState === 'open') {
      try { mediaSourceRef.current.endOfStream(); } catch (_) {}
    }
    mediaSourceRef.current = null;
  }, []);

  // ── Gắn src trực tiếp (fallback khi server không hỗ trợ Range) ──────────
  const useFallbackSrc = useCallback((audio, src) => {
    audio.src = src;
    audio.load();
    if (isPlaying) audio.play().catch(() => setPlaying(false));
  }, [isPlaying, setPlaying]);

  // ── Fetch một đoạn bytes và đẩy vào SourceBuffer ─────────────────────────
  const fetchRange = useCallback(async (src, byteStart) => {
    if (abortCtrlRef.current) abortCtrlRef.current.abort();
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;

    try {
      const res = await fetch(src, {
        signal: ctrl.signal,
        headers: { Range: `bytes=${byteStart}-` },
      });

      if (res.status !== 206) {
        rangeSupported.current = false;
        teardown();
        if (audioRef.current) useFallbackSrc(audioRef.current, src);
        return;
      }

      rangeSupported.current = true;
      const buffer = await res.arrayBuffer();

      if (!sourceBufferRef.current || ctrl.signal.aborted) return;

      const sb = sourceBufferRef.current;
      if (sb.updating) {
        await new Promise((resolve) => sb.addEventListener('updateend', resolve, { once: true }));
      }
      if (ctrl.signal.aborted) return;
      sb.appendBuffer(buffer);
    } catch (err) {
      if (err.name !== 'AbortError') console.error('[MusicPlayer] fetchRange error:', err);
    }
  }, [teardown, useFallbackSrc]);

  // ── Khởi tạo MediaSource và tải đoạn đầu ─────────────────────────────────
  const initMediaSource = useCallback((audio, src) => {
    if (!window.MediaSource) {
      useFallbackSrc(audio, src);
      return;
    }

    teardown();

    const ms = new MediaSource();
    mediaSourceRef.current = ms;
    audio.src = URL.createObjectURL(ms);

    ms.addEventListener('sourceopen', async () => {
      let mimeType = 'audio/mpeg';
      if (src.includes('.ogg')) mimeType = 'audio/ogg; codecs="vorbis"';
      else if (src.includes('.aac')) mimeType = 'audio/aac';
      else if (src.includes('.mp4') || src.includes('.m4a')) mimeType = 'audio/mp4';

      if (!MediaSource.isTypeSupported(mimeType)) {
        teardown();
        useFallbackSrc(audio, src);
        return;
      }

      try {
        const sb = ms.addSourceBuffer(mimeType);
        sourceBufferRef.current = sb;
        await fetchRange(src, 0);
        if (isPlaying) audio.play().catch(() => setPlaying(false));
      } catch (err) {
        console.error('[MusicPlayer] MediaSource setup error:', err);
        teardown();
        useFallbackSrc(audio, src);
      }
    }, { once: true });
  }, [teardown, fetchRange, isPlaying, setPlaying, useFallbackSrc]);

  // ── Khi bài hát thay đổi, khởi tạo lại ──────────────────────────────────
  useEffect(() => {
    if (!currentSong?.src || !audioRef.current) return;
    rangeSupported.current = null; // reset mỗi bài mới
    const initialDuration = Number(currentSong.duration_seconds || currentSong.duration || 0);
    rangeSupported.current = false;
    setCurrentTime(0);
    setDuration(Number.isFinite(initialDuration) ? initialDuration : 0);
    teardown();
    useFallbackSrc(audioRef.current, currentSong.src);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSong?.src]);

  // ── Điều khiển play / pause ───────────────────────────────────────────────
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentSong) return;
    if (isPlaying) {
      audio.play().catch(() => setPlaying(false));
    } else {
      audio.pause();
    }
  }, [isPlaying, currentSong, setPlaying]);

  // ── Cleanup khi unmount ───────────────────────────────────────────────────
  useEffect(() => () => teardown(), [teardown]);

  // ── Hàm lấy danh sách playlist của user ────────────────────────────────
  const handleAddToPlaylistClick = async () => {
    setIsLoadingPlaylists(true);
    try {
      // TODO: Thay bằng API call thực tế từ playlistApi hoặc mediaApi
      // Ví dụ: const response = await playlistApi.getUserPlaylists();
      // setUserPlaylists(response.data);
      
      // Mock data để test:
      const mockPlaylists = [
        { id: 1, name: 'Nhạc yêu thích' },
        { id: 2, name: 'Workout Music' },
      ];
      setUserPlaylists(mockPlaylists);
    } catch (error) {
      console.error('Error fetching playlists:', error);
    } finally {
      setIsLoadingPlaylists(false);
    }
    setShowPlaylistModal(true);
  };

  // ── Hàm xử lý khi user chọn playlist ───────────────────────────────────
  const handleSelectPlaylist = async (playlist) => {
    setSelectedPlaylist(playlist);
    try {
      // TODO: Thay bằng API call thực tế
      // await mediaApi.addToPlaylist(currentSong.id, playlist.id);
      console.log(`Added "${currentSong.title}" to "${playlist.name}"`);
      setShowPlaylistModal(false);
      setSelectedPlaylist(null);
      // Có thể thêm toast notification thành công
    } catch (error) {
      console.error('Error adding to playlist:', error);
    }
  };

  // ── Hàm xử lý khi user chọn "Tạo mới" ──────────────────────────────────
  const handleCreateNewPlaylist = async () => {
    setShowPlaylistModal(false);
    try {
      // Tạo playlist mới với mock ID = 1
      const newPlaylistId = 1;
      
      // Thêm song vào playlist
      if (currentSong?.id) {
        console.log(`Added song ${currentSong.id} to playlist ${newPlaylistId}`);
      }
      
      // Chuyển hướng tới trang chi tiết playlist
      navigate(`/playlist/${newPlaylistId}`, {
        state: { newPlaylist: true, songJustAdded: currentSong.id }
      });
    } catch (error) {
      console.error('Error creating playlist:', error);
    }
  };

  // ── Hàm xử lý click nút lyrics ────────────────────────────────────────
  const handleLyricsClick = () => {
    if (currentSong?.id) {
      navigate(`/media/${currentSong.id}`);
    }
  };

  // ── Hàm xử lý click expand (mở MediaDetail) ────────────────────────────
  const handleExpandClick = () => {
    if (currentSong?.id) {
      navigate(`/media/${currentSong.id}`);
    }
  };

  if (!currentSong) return null;

  // ── Handlers UI ───────────────────────────────────────────────────────────
  const formatTime = (secs) => {
    if (isNaN(secs) || secs === Infinity) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleTimeUpdate  = () => setCurrentTime(audioRef.current.currentTime || 0);
  const handleLoadedMeta  = () => {
    const nextDuration = audioRef.current.duration;
    if (Number.isFinite(nextDuration) && nextDuration > 0) setDuration(nextDuration);
  };
  const handleCanPlay     = () => { if (isPlaying) audioRef.current.play().catch(() => setPlaying(false)); };
  const hasNext = queue.length > 1 && (shuffle || repeatMode === 'all' || currentIndex < queue.length - 1);
  const hasPrevious = queue.length > 1 && currentIndex > 0;

  const handleEnded = () => {
    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      setPlaying(true);
      audioRef.current.play().catch(() => setPlaying(false));
      return;
    }
    playNext({ fromEnded: true });
  };

  const handleFavorite = async () => {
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
      alert(error.message || 'Không cập nhật được yêu thích');
    }
  };

  const handleAddToPlaylist = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await addMediaToDefaultPlaylist(currentSong.id);
      alert(`Đã thêm "${currentSong.title}" vào playlist.`);
    } catch (error) {
      alert(error.message || 'Không thêm được vào playlist');
    }
  };

  const handleProgressChange = async (e) => {
    const newTime = parseFloat(e.target.value);
    if (audioRef.current) audioRef.current.currentTime = newTime;
    setCurrentTime(newTime);

    if (rangeSupported.current && currentSong?.src && duration > 0) {
      const audio = audioRef.current;
      const buffered = audio.buffered;

      let alreadyBuffered = false;
      for (let i = 0; i < buffered.length; i++) {
        if (newTime >= buffered.start(i) && newTime <= buffered.end(i)) {
          alreadyBuffered = true;
          break;
        }
      }

      if (!alreadyBuffered && currentSong.src) {
        try {
          const headRes = await fetch(currentSong.src, { method: 'HEAD' });
          const totalBytes = parseInt(headRes.headers.get('Content-Length') || '0', 10);
          if (totalBytes > 0) {
            const byteOffset = Math.floor((newTime / duration) * totalBytes);
            if (sourceBufferRef.current && !sourceBufferRef.current.updating) {
              try {
                sourceBufferRef.current.remove(0, Infinity);
                await new Promise((res) =>
                  sourceBufferRef.current.addEventListener('updateend', res, { once: true })
                );
              } catch (_) {}
            }
            fetchRange(currentSong.src, byteOffset);
          }
        } catch (_) {}
      }
    }
  };

  const handleVolumeChange = (e) => {
    const v = parseInt(e.target.value, 10);
    setVolume(v);
    if (audioRef.current) audioRef.current.volume = v / 100;
    setIsMuted(v === 0);
  };

  const handleToggleMute = () => {
    if (isMuted) {
      const target = prevVolume === 0 ? 50 : prevVolume;
      setVolume(target);
      if (audioRef.current) audioRef.current.volume = target / 100;
      setIsMuted(false);
    } else {
      setPrevVolume(volume);
      setVolume(0);
      if (audioRef.current) audioRef.current.volume = 0;
      setIsMuted(true);
    }
  };

  const songImage       = currentSong.image || '/album.svg';
  const progressPercent = duration ? (currentTime / duration) * 100 : 0;

  return (
    <div className="fixed-music-player">
      <audio
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMeta}
        onDurationChange={handleLoadedMeta}
        onCanPlay={handleCanPlay}
        onEnded={handleEnded}
      />

      {/* 1. CỤM BÊN TRÁI */}
      <div className="player-left">
        <img
          src={songImage}
          alt={currentSong.title}
          className="player-song-cover"
          onError={(event) => { event.currentTarget.src = '/album.svg'; }}
        />
        <div className="player-song-details">
          <h4 className="player-song-title">{currentSong.title}</h4>
          <p className="player-song-artist">{currentSong.artist}</p>
        </div>
        <div className="player-song-actions-vertical">
          <button className="player-action-btn" onClick={handleFavorite}>
            <img src={isHearted ? '/hearted.svg' : '/heart.svg'} alt="Like" />
          </button>
          <button className="player-action-btn" onClick={handleAddToPlaylist}>
            <img src="/AddtoPlaylist.svg" alt="Add to playlist" />
          </button>
        </div>
      </div>

      {/* 2. CỤM GIỮA */}
      <div className="player-center">
        <div className="player-controls">
          <button
            className={`control-btn ${shuffle ? 'active' : ''}`}
            onClick={toggleShuffle}
            title={shuffle ? 'Tắt phát ngẫu nhiên' : 'Bật phát ngẫu nhiên'}
          >
            <img src="/Shuffle.svg" alt="Shuffle" />
          </button>
          <button
            className="control-btn"
            onClick={playPrevious}
            disabled={!hasPrevious}
            title="Bài trước"
          >
            <img src="/SkipBack.svg" alt="Back" />
          </button>
          <button className="control-btn play-pause-main-btn" onClick={() => setPlaying(!isPlaying)}>
            <img src={isPlaying ? '/Pause.svg' : '/Play.svg'} alt="Toggle" />
          </button>
          <button
            className="control-btn"
            onClick={() => playNext()}
            disabled={!hasNext}
            title="Bài tiếp theo"
          >
            <img src="/SkipFwd.svg" alt="Next" />
          </button>
          <button
            className={`control-btn ${repeatMode !== 'off' ? 'active' : ''}`}
            onClick={toggleRepeatMode}
            title={repeatMode === 'one' ? 'Lặp lại một bài' : repeatMode === 'all' ? 'Lặp lại danh sách' : 'Không lặp'}
          >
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
              value={currentTime}
              onChange={handleProgressChange}
              className="invisible-range-slider"
            />
          </div>
          <div className="player-song-actions-vertical">
            <button 
              className="player-action-btn" 
              onClick={() => setIsHearted(!isHearted)}
              title="Thích bài hát"
            >
              <img src={isHearted ? '/hearted.svg' : '/heart.svg'} alt="Like" />
              <span className="tooltip">Thích</span>
            </button>
            <button 
              className="player-action-btn"
              onClick={handleAddToPlaylistClick}
              title="Thêm vào playlist"
            >
              <img src="/AddtoPlaylist.svg" alt="Add to playlist" />
              <span className="tooltip">Thêm vào playlist</span>
            </button>
          </div>
        </div>

        {/* 2. CỤM GIỮA */}
        <div className="player-center">
          <div className="player-controls">
            <button className="control-btn" title="Trộn ngẫu nhiên">
              <img src="/Shuffle.svg"  alt="Shuffle" />
              <span className="tooltip">Trộn ngẫu nhiên</span>
            </button>
            <button className="control-btn" title="Bài trước">
              <img src="/SkipBack.svg" alt="Back" />
              <span className="tooltip">Bài trước</span>
            </button>
            <button 
              className="control-btn play-pause-main-btn" 
              onClick={() => setPlaying(!isPlaying)}
              title={isPlaying ? "Tạm dừng" : "Phát"}
            >
              <img src={isPlaying ? '/Pause.svg' : '/Play.svg'} alt="Toggle" />
            </button>
            <button className="control-btn" title="Bài tiếp theo">
              <img src="/SkipFwd.svg" alt="Next" />
              <span className="tooltip">Bài tiếp theo</span>
            </button>
            <button className="control-btn" title="Lặp lại">
              <img src="/Repeat.svg"  alt="Repeat" />
              <span className="tooltip">Lặp lại</span>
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
                value={currentTime}
                onChange={handleProgressChange}
                className="invisible-range-slider"
              />
            </div>
            <span className="time-text">{formatTime(duration)}</span>
          </div>
        </div>

        {/* 3. CỤM BÊN PHẢI */}
        <div className="player-right">
          <button 
            className="utility-btn" 
            title="Lời bài hát"
            onClick={handleLyricsClick}
          >
            <img src="/lyric.svg"   alt="Lyrics" />
            <span className="tooltip">Lời bài hát</span>
          </button>
          <button className="utility-btn" title="Danh sách phát">
            <img src="/playlist.svg" alt="Queue" />
            <span className="tooltip">Danh sách phát</span>
          </button>

          <div className="volume-control-wrapper">
            <button 
              className="utility-btn" 
              onClick={handleToggleMute}
              title={isMuted ? "Bật tiếng" : "Tắt tiếng"}
            >
              <img src={isMuted ? '/Mute.svg' : '/Volume.svg'} alt="Volume" />
              <span className="tooltip">{isMuted ? "Bật tiếng" : "Tắt tiếng"}</span>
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

          <button 
            className="utility-btn" 
            onClick={handleExpandClick}
            title="Mở rộng"
          >
            <img src="/expand.svg" alt="Expand" />
            <span className="tooltip">Mở rộng</span>
          </button>
        </div>
      </div>

      {/* MODAL THÊM VÀO PLAYLIST */}
      {showPlaylistModal && (
        <div className="modal-overlay" onClick={() => setShowPlaylistModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Thêm vào playlist</h3>
              <button 
                className="modal-close-btn"
                onClick={() => setShowPlaylistModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body">
              {isLoadingPlaylists ? (
                <div className="modal-loading">Đang tải...</div>
              ) : userPlaylists.length === 0 ? (
                <div className="modal-empty">
                  <p>Bạn chưa có playlist nào</p>
                  <button 
                    className="btn-create-playlist"
                    onClick={handleCreateNewPlaylist}
                  >
                    + Tạo playlist mới
                  </button>
                </div>
              ) : (
                <>
                  <div className="playlist-list">
                    {userPlaylists.map((playlist) => (
                      <div 
                        key={playlist.id} 
                        className="playlist-item"
                        onClick={() => handleSelectPlaylist(playlist)}
                      >
                        <div className="playlist-item-info">
                          <p className="playlist-item-name">{playlist.name}</p>
                        </div>
                        {selectedPlaylist?.id === playlist.id && (
                          <span className="playlist-item-selected">✓</span>
                        )}
                      </div>
                    ))}
                  </div>
                  <button 
                    className="btn-create-playlist"
                    onClick={handleCreateNewPlaylist}
                  >
                    + Tạo playlist mới
                  </button>
                </>
              )}
            </div>

            {userPlaylists.length > 0 && selectedPlaylist && (
              <div className="modal-footer">
                <button 
                  className="btn-cancel"
                  onClick={() => setShowPlaylistModal(false)}
                >
                  Hủy
                </button>
                <button 
                  className="btn-confirm"
                  onClick={() => handleSelectPlaylist(selectedPlaylist)}
                >
                  Thêm
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export default MusicPlayer;