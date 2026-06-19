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
  (error) => Promise.reject(normalizeApiError(error))
);

export default apiClient;
