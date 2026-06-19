import axios from 'axios';

import useAuthStore from '../store/authStore';

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000',
  timeout: 30000
});

export function resolveApiUrl(path) {
  if (!path || /^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }

  const baseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';
  if (baseUrl === '/') {
    return path;
  }

  return `${baseUrl.replace(/\/+$/, '')}/${String(path).replace(/^\/+/, '')}`;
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
  normalized.code = payload?.error?.code || (status ? 'API_REQUEST_FAILED' : 'NETWORK_ERROR');
  normalized.status = status;
  normalized.details = payload?.error?.details || null;
  normalized.isNormalizedApiError = true;
  return normalized;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    
    // Handle 401 Unauthorized - try to refresh token
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      
      try {
        const authStore = useAuthStore.getState();
        const refreshToken = authStore.refreshToken;
        
        if (refreshToken) {
          // Try to refresh the token
          const response = await apiClient.post('/api/auth/refresh', { refreshToken });
          const { accessToken, refreshToken: newRefreshToken, user } = response.data.data;
          
          // Update the store with new tokens
          authStore.setSession({
            accessToken,
            refreshToken: newRefreshToken || refreshToken,
            user: user || authStore.user
          });
          
          // Retry the original request with new token
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return apiClient(originalRequest);
        }
      } catch (refreshError) {
        // Token refresh failed, clear session
        useAuthStore.getState().clearSession();
        // Redirect to login if not already there
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
    }
    
    return Promise.reject(normalizeApiError(error));
  }
);

export default apiClient;
