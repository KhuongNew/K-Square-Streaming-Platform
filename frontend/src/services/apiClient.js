
import axios from 'axios';

import useAuthStore from '../store/authStore';

/*
 * Local development:
 *   Browser -> /api/* -> Vite proxy -> http://localhost:8080/api/*
 *
 * Vercel:
 *   Browser -> /api/* -> Vercel rewrite -> ngrok backend /api/*
 *
 * Không dùng localhost làm giá trị mặc định vì localhost trên Vercel
 * hoặc trên máy người dùng không phải là backend của dự án.
 */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim() || '/';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  withCredentials: true
});

export function resolveApiUrl(path) {
  if (
    !path
    || /^https?:\/\//i.test(path)
    || path.startsWith('data:')
    || path.startsWith('blob:')
  ) {
    return path;
  }

  // Khi dùng cùng domain qua Vite/Vercel proxy.
  if (API_BASE_URL === '/') {
    return path.startsWith('/') ? path : `/${path}`;
  }

  return `${API_BASE_URL.replace(/\/+$/, '')}/${String(path).replace(/^\/+/, '')}`;
}

export function cacheBustedApiUrl(path, version) {
  const resolved = resolveApiUrl(path);

  if (
    !resolved
    || !version
    || resolved.startsWith('blob:')
    || resolved.startsWith('data:')
  ) {
    return resolved;
  }

  const separator = resolved.includes('?') ? '&' : '?';
  return `${resolved}${separator}v=${encodeURIComponent(String(version))}`;
}

apiClient.interceptors.request.use((config) => {
  const accessToken = useAuthStore.getState().accessToken;

  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }

  return config;
});

export function normalizeApiError(error) {
  if (error?.isNormalizedApiError) {
    return error;
  }

  const status = error?.response?.status || 0;
  const payload = error?.response?.data;

  const normalized = new Error(
    payload?.error?.message
      || error?.message
      || 'The request could not be completed'
  );

  normalized.name = 'ApiError';
  normalized.code =
    payload?.error?.code
    || (status ? 'API_REQUEST_FAILED' : 'NETWORK_ERROR');
  normalized.status = status;
  normalized.details = payload?.error?.details || null;
  normalized.isNormalizedApiError = true;

  return normalized;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (!originalRequest) {
      return Promise.reject(normalizeApiError(error));
    }

    const isRefreshRequest =
      String(originalRequest.url || '').includes('/api/auth/refresh');

    // Khi access token hết hạn, chỉ thử refresh một lần.
    if (
      error.response?.status === 401
      && !originalRequest._retry
      && !isRefreshRequest
    ) {
      originalRequest._retry = true;

      try {
        const authStore = useAuthStore.getState();
        const refreshToken = authStore.refreshToken;

        if (refreshToken) {
          const response = await apiClient.post('/api/auth/refresh', {
            refreshToken
          });

          const {
            accessToken,
            refreshToken: newRefreshToken,
            user
          } = response.data.data;

          authStore.setSession({
            accessToken,
            refreshToken: newRefreshToken || refreshToken,
            user: user || authStore.user
          });

          originalRequest.headers = originalRequest.headers || {};
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;

          return apiClient(originalRequest);
        }
      } catch (refreshError) {
        useAuthStore.getState().clearSession();

        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }

        return Promise.reject(normalizeApiError(refreshError));
      }
    }

    return Promise.reject(normalizeApiError(error));
  }
);

export default apiClient;

