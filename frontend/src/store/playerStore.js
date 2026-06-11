import { create } from 'zustand';

const usePlayerStore = create((set) => ({
  currentMedia: null,
  isPlaying: false,
  setCurrentMedia(currentMedia) {
    set({ currentMedia, isPlaying: false });
  },
  setPlaying(isPlaying) {
    set({ isPlaying });
  },
  clearPlayer() {
    set({ currentMedia: null, isPlaying: false });
  }
}));

export default usePlayerStore;
