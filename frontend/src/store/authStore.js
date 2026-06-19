import { create } from 'zustand';

const STORAGE_KEY = 'ksquare.auth';

function readStoredSession() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return {};
  }
}

const storedSession = readStoredSession();

// ========================================================
// ĐIỀU CHỈNH DỮ LIỆU GIẢ LẬP ĐỂ TEST CÁC LOẠI TÀI KHOẢN
// ========================================================

const mockSession = {
  accessToken: 'fake-access-token',
  refreshToken: 'fake-refresh-token',
  
  // Bạn có thể mở khóa (uncomment) hoặc thay đổi thuộc tính bên dưới để test:
  
  // Cấu hình 1: Tài khoản người dùng THƯỜNG (Bị chặn Premium, Hiện nút mua gói)
  //
  // user: {
  //   id: 'mock-normal',
  //   name: 'Normal User',
  //   email: 'user@ksquare.com',
  //   role: 'USER',
  //   isPremium: false 
  // }
  //

  // Cấu hình 2: Tài khoản người dùng PREMIUM (Nghe được nhạc VIP, Ẩn nút mua gói)
  //
  user: {
    id: 'mock-premium',
    name: 'VIP Member',
    email: 'premium@ksquare.com',
    role: 'USER',
    isPremium: true
  }
  //

  // Cấu hình 3: Tài khoản ADMIN (Toàn quyền hệ thống, vượt qua mọi Gate, ẩn nút mua gói)
  // user: {
  //   id: 'mock-admin',
  //   name: 'Tester Admin',
  //   email: 'admin@ksquare.com',
  //   role: 'ADMIN',
  //   isPremium: false // Admin không cần mua gói nhưng vẫn vượt qua check nhờ logic (user.role === 'ADMIN')
  // }
};

const useAuthStore = create((set) => ({
  accessToken: storedSession.accessToken || mockSession.accessToken,
  refreshToken: storedSession.refreshToken || mockSession.refreshToken,
  user: storedSession.user || mockSession.user,
  setSession(session) {
    const nextSession = {
      accessToken: session.accessToken || null,
      refreshToken: session.refreshToken || null,
      user: session.user || null
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    set(nextSession);
  },
  setUser(user) {
    const current = readStoredSession();
    const nextSession = { ...current, user };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    set({ user });
  },
  clearSession() {
    localStorage.removeItem(STORAGE_KEY);
    set({ accessToken: null, refreshToken: null, user: null });
  }
}));

export default useAuthStore;
