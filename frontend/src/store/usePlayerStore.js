import { create } from 'zustand';

function sameSong(a, b) {
  return String(a?.id) === String(b?.id);
}

function normalizeQueue(song, queue = []) {
  const candidates = Array.isArray(queue) && queue.length ? queue : [song];
  return candidates.filter((item) => item?.id);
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

  playSong(song, queue) {
    if (!song?.id) return;
    const nextQueue = normalizeQueue(song, queue);
    const nextIndex = Math.max(0, nextQueue.findIndex((item) => sameSong(item, song)));
    set({
      currentSong: song,
      queue: nextQueue,
      currentIndex: nextIndex,
      isPlaying: true
    });
  },

  playQueue(queue, startIndex = 0) {
    const nextQueue = normalizeQueue(queue?.[startIndex], queue);
    if (!nextQueue.length) return;
    const safeIndex = Math.min(Math.max(startIndex, 0), nextQueue.length - 1);
    set({
      currentSong: nextQueue[safeIndex],
      queue: nextQueue,
      currentIndex: safeIndex,
      isPlaying: true
    });
  },

  setPlaying(isPlaying) {
    set({ isPlaying });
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
      isPlaying: true
    });
  },

  playPrevious() {
    const { queue, currentIndex } = get();
    if (!queue.length) return;
    const prevIndex = currentIndex <= 0 ? 0 : currentIndex - 1;
    set({
      currentSong: queue[prevIndex],
      currentIndex: prevIndex,
      isPlaying: true
    });
  },

  closePlayer() {
    set({
      currentSong: null,
      isPlaying: false,
      queue: [],
      currentIndex: -1,
      repeatMode: 'off',
      shuffle: false
    });
  }
}));

export default usePlayerStore;
