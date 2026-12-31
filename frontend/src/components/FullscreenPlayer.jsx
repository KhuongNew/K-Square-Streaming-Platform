import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import usePlayerStore from '../store/usePlayerStore';
import ArtistLinks from './ArtistLinks';
import { getMediaTimedLyrics } from '../services/mediaApi';
import {
  findActiveLyricIndex,
  normalizeLyricLines
} from '../utils/lyricsSync';
import '../assets/css/FullscreenPlayer.css';

function FullscreenPlayer({
  isHearted,
  favoriteCount = 0,
  onToggleFavorite,
  onAddToPlaylist,
  onClose
}) {
  const navigate = useNavigate();
  const {
    currentSong,
    playbackTime,
    requestSeek
  } = usePlayerStore();

  const [lyricsData, setLyricsData] = useState(null);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const activeLineRef = useRef(null);
  const lyricsContainerRef = useRef(null);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!currentSong?.id) return undefined;
    let cancelled = false;
    setLoadingLyrics(true);

    getMediaTimedLyrics(currentSong.id)
      .then((res) => {
        if (!cancelled) setLyricsData(res);
      })
      .catch(() => {
        if (!cancelled) setLyricsData(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingLyrics(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentSong?.id]);

  const lyricsLines = useMemo(() => normalizeLyricLines(lyricsData), [lyricsData]);
  const currentMs = playbackTime * 1000;
  const activeIndex = useMemo(
    () => findActiveLyricIndex(lyricsLines, currentMs),
    [lyricsLines, currentMs]
  );

  useEffect(() => {
    if (activeIndex < 0 || !activeLineRef.current || !lyricsContainerRef.current) return;
    const container = lyricsContainerRef.current;
    const lineEl = activeLineRef.current;
    const targetTop = lineEl.offsetTop - container.clientHeight * 0.42 + lineEl.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth'
    });
  }, [activeIndex]);

  if (!currentSong) return null;

  const songImage = currentSong.image || currentSong.cover || '/album.svg';

  const handleOpenDetail = () => {
    onClose();
    navigate(`/media/${currentSong.id}`);
  };

  return (
    <div className="fs-player-overlay" role="dialog" aria-modal="true" aria-label="Trình phát toàn màn hình">
      <div
        className="fs-player-backdrop"
        style={{ backgroundImage: `url(${songImage})` }}
        aria-hidden="true"
      />
      <div className="fs-player-scrim" aria-hidden="true" />

      <button
        type="button"
        className="fs-close-btn"
        onClick={onClose}
        title="Thu gọn (Esc)"
        aria-label="Thu gọn toàn màn hình"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      <div className="fs-player-content">
        <div className="fs-left-column">
          <div className="fs-cover-frame">
            <img
              src={songImage}
              alt={currentSong.title}
              className="fs-cover-img"
              onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/album.svg'; }}
            />
          </div>

          <div className="fs-track-meta">
            <h2 className="fs-track-title" title={currentSong.title}>
              {currentSong.title}
            </h2>
            <div className="fs-track-artists" onClick={onClose}>
              <ArtistLinks
                artists={currentSong.artistLinks}
                fallback={currentSong.artist || 'Unknown Artist'}
              />
            </div>

            <div className="fs-track-actions">
              <button
                type="button"
                className={`fs-icon-action fs-icon-action--with-count ${isHearted ? 'active' : ''}`}
                onClick={onToggleFavorite}
                title={isHearted ? 'Bỏ yêu thích' : 'Yêu thích'}
                aria-label={isHearted ? 'Bỏ yêu thích' : 'Yêu thích'}
              >
                <img src={isHearted ? '/hearted.svg' : '/heart.svg'} alt="" />
                <span className="fs-action-count">{Number(favoriteCount || 0).toLocaleString('vi-VN')}</span>
              </button>

              <button
                type="button"
                className="fs-icon-action"
                onClick={onAddToPlaylist}
                title="Thêm vào playlist"
                aria-label="Thêm vào playlist"
              >
                <img src="/AddtoPlaylist.svg" alt="" />
              </button>

              <button
                type="button"
                className="fs-icon-action fs-icon-action--circle"
                onClick={handleOpenDetail}
                title="Mở trang chi tiết bài hát"
                aria-label="Mở trang chi tiết bài hát"
              >
                <img src="/info.svg" alt="" />
              </button>
            </div>
          </div>
        </div>

        <div className="fs-right-column">
          {loadingLyrics ? (
            <div className="fs-lyrics-empty">Đang tải lời bài hát...</div>
          ) : lyricsLines.length > 0 ? (
            <div className="fs-lyrics-scroll" ref={lyricsContainerRef} aria-label="Lời bài hát đồng bộ">
              <div className="fs-lyrics-spacer" />
              {lyricsLines.map((line, idx) => {
                const isActive = idx === activeIndex;
                const isPast = activeIndex >= 0 && idx < activeIndex;
                return (
                  <button
                    key={`${line.startMs}-${line.index}`}
                    ref={isActive ? activeLineRef : null}
                    type="button"
                    className={`fs-lyric-line ${isActive ? 'is-active' : ''} ${isPast ? 'is-past' : ''}`}
                    onClick={() => requestSeek(Math.max(0, line.startMs / 1000))}
                    title="Bấm để tua đến câu này"
                  >
                    {line.text}
                  </button>
                );
              })}
              <div className="fs-lyrics-spacer" />
            </div>
          ) : (
            <div className="fs-lyrics-empty">
              <img src="/lyric.svg" alt="" className="fs-lyrics-empty-icon" />
              <p>Bài hát này hiện chưa có lời đồng bộ.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default FullscreenPlayer;
