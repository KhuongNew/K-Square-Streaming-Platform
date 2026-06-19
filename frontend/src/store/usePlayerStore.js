import { create } from 'zustand';

const usePlayerStore = create((set) => ({
  currentSong: null,     // Lưu thông tin bài hát đang phát (id, title, artist, img,...)
  isPlaying: false,      // Trạng thái phát/tạm dừng

  // Hàm kích hoạt phát bài hát mới
  playSong: (song) => set({ currentSong: song, isPlaying: true }),
  
  // Hàm toggle trạng thái chơi nhạc
  setPlaying: (isPlaying) => set({ isPlaying }),
  
  // Hàm đóng/tắt trình phát nhạc nếu cần
  closePlayer: () => set({ currentSong: null, isPlaying: false })
}));

export default usePlayerStore;