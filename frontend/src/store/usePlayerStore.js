import { create } from 'zustand';
import { normalizeMediaItem } from '../services/catalogApi';

function sameSong(a, b) {
  return String(a?.id) === String(b?.id);
}

function normalizeQueue(song, queue = []) {
  const candidates = Array.isArray(queue) && queue.length ? queue : [song];
  return candidates.filter((item) => item?.id).map(normalizeMediaItem);
}

function pickRandomIndex(length, currentIndex) {
  if (length <= 1) return currentIndex;
  let next = currentIndex;
  while (next === currentIndex) {
    next = Math.floor(Math.random() * length);
  }
  return next;
}

const usePlayerStore = create((set, get) => ({
  currentSong: null,
  isPlaying: false,
  queue: [],
  currentIndex: -1,
  repeatMode: 'off',
  shuffle: false,
  playbackTime: 0,
  playbackDuration: 0,
  isFullscreen: false,
  seekRequest: null,

  playSong(song, queue) {
    if (!song?.id) return;
    const normalizedSong = normalizeMediaItem(song);
    const nextQueue = normalizeQueue(normalizedSong, queue);
    const nextIndex = Math.max(0, nextQueue.findIndex((item) => sameSong(item, normalizedSong)));
    set({
      currentSong: normalizedSong,
      queue: nextQueue,
      currentIndex: nextIndex,
      isPlaying: true,
      playbackTime: 0,
      playbackDuration: Number(normalizedSong.duration_seconds || normalizedSong.duration || 0) || 0
    });
  },

  playQueue(queue, startIndex = 0) {
    const nextQueue = normalizeQueue(queue?.[startIndex], queue);
    if (!nextQueue.length) return;
    const safeIndex = Math.min(Math.max(startIndex, 0), nextQueue.length - 1);
    set({
      currentSong: normalizeMediaItem(nextQueue[safeIndex]),
      queue: nextQueue,
      currentIndex: safeIndex,
      isPlaying: true,
      playbackTime: 0,
      playbackDuration: Number(nextQueue[safeIndex].duration_seconds || nextQueue[safeIndex].duration || 0) || 0
    });
  },

  setPlaying(isPlaying) {
    set({ isPlaying });
  },

  setPlaybackPosition(playbackTime, playbackDuration) {
    set({
      playbackTime: Number.isFinite(playbackTime) ? playbackTime : 0,
      playbackDuration: Number.isFinite(playbackDuration) ? playbackDuration : 0
    });
  },

  setFullscreen(isFullscreen) {
    set({ isFullscreen: Boolean(isFullscreen) });
  },

  toggleFullscreen() {
    set((state) => ({ isFullscreen: !state.isFullscreen }));
  },

  requestSeek(timeSeconds) {
    const safeTime = Math.max(0, Number(timeSeconds) || 0);
    set({
      seekRequest: { time: safeTime, nonce: Date.now() + Math.random() },
      playbackTime: safeTime
    });
  },

  clearSeekRequest() {
    set({ seekRequest: null });
  },

  toggleShuffle() {
    set((state) => ({ shuffle: !state.shuffle }));
  },

  toggleRepeatMode() {
    set((state) => {
      const next = state.repeatMode === 'off'
        ? 'all'
        : state.repeatMode === 'all'
          ? 'one'
          : 'off';
      return { repeatMode: next };
    });
  },

  playNext({ fromEnded = false } = {}) {
    const { queue, currentIndex, repeatMode, shuffle } = get();
    if (!queue.length) {
      set({ isPlaying: false });
      return;
    }

    if (repeatMode === 'one' && fromEnded) {
      const current = queue[currentIndex] || get().currentSong;
      set({ currentSong: { ...current }, isPlaying: true });
      return;
    }

    const atEnd = currentIndex >= queue.length - 1;
    if (atEnd && repeatMode !== 'all' && !shuffle) {
      set({ isPlaying: false });
      return;
    }

    const nextIndex = shuffle
      ? pickRandomIndex(queue.length, currentIndex)
      : atEnd
        ? 0
        : currentIndex + 1;

    set({
      currentSong: queue[nextIndex],
      currentIndex: nextIndex,
      isPlaying: true,
      playbackTime: 0,
      playbackDuration: Number(queue[nextIndex]?.duration_seconds || queue[nextIndex]?.duration || 0) || 0
    });
  },

  playPrevious() {
    const { queue, currentIndex, repeatMode } = get();
    if (!queue.length) return;
    const prevIndex = currentIndex <= 0
      ? (repeatMode === 'all' ? queue.length - 1 : 0)
      : currentIndex - 1;
    set({
      currentSong: queue[prevIndex],
      currentIndex: prevIndex,
      isPlaying: true,
      playbackTime: 0,
      playbackDuration: Number(queue[prevIndex]?.duration_seconds || queue[prevIndex]?.duration || 0) || 0
    });
  },

  closePlayer() {
    set({
      currentSong: null,
      isPlaying: false,
      queue: [],
      currentIndex: -1,
      repeatMode: 'off',
      shuffle: false,
      playbackTime: 0,
      playbackDuration: 0,
      isFullscreen: false,
      seekRequest: null
    });
  }
}));

export default usePlayerStore;
