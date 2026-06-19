import { logout } from '../services/authApi';
import useAuthStore from '../store/authStore';

export async function performLogout(navigate) {
  const { refreshToken, clearSession } = useAuthStore.getState();
  try {
    await logout(refreshToken);
  } catch {
    // Clear local session even when the auth service cannot be reached.
  } finally {
    clearSession();
    navigate('/login', { replace: true });
  }
}
