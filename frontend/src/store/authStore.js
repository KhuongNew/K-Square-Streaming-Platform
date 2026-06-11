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

const useAuthStore = create((set) => ({
  accessToken: storedSession.accessToken || null,
  refreshToken: storedSession.refreshToken || null,
  user: storedSession.user || null,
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
