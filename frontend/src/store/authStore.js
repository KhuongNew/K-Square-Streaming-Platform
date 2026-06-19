import { create } from 'zustand';

const STORAGE_KEY = 'ksquare.auth';

function normalizeUser(user) {
  if (!user) return null;
  const roles = Array.isArray(user.roles)
    ? user.roles
    : user.role
      ? [user.role]
      : [];
  const role = roles.includes('ADMIN')
    ? 'ADMIN'
    : roles.includes('PREMIUM')
      ? 'PREMIUM'
      : (user.role || 'USER');

  return {
    ...user,
    role,
    roles,
    isPremium: Boolean(user.isPremium || roles.includes('PREMIUM') || role === 'PREMIUM')
  };
}

function readStoredSession() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    return {
      ...stored,
      user: normalizeUser(stored.user)
    };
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
      user: normalizeUser(session.user)
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    set(nextSession);
  },
  setUser(user) {
    const current = readStoredSession();
    const nextSession = { ...current, user: normalizeUser(user) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    set({ user: nextSession.user });
  },
  clearSession() {
    localStorage.removeItem(STORAGE_KEY);
    set({ accessToken: null, refreshToken: null, user: null });
  }
}));

export default useAuthStore;
