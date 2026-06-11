import apiClient from './apiClient';

export async function registerAccount(payload) {
  const response = await apiClient.post('/api/auth/register', payload);
  return response.data.data;
}

export async function login(payload) {
  const response = await apiClient.post('/api/auth/login', payload);
  return response.data.data;
}

export async function getCurrentUser() {
  const response = await apiClient.get('/api/auth/me');
  return response.data.data.user;
}

export async function logout(refreshToken) {
  const response = await apiClient.post('/api/auth/logout', refreshToken ? { refreshToken } : {});
  return response.data.data;
}
