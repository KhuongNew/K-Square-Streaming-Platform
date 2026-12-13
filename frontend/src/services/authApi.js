import apiClient from './apiClient';

export async function registerAccount(payload) {
  const response = await apiClient.post('/api/auth/register', payload);
  return response.data.data;
}

export async function verifyEmail(token) {
  const response = await apiClient.post('/api/auth/verify-email', { token });
  return response.data.data;
}

export async function resendEmailVerification(email) {
  const response = await apiClient.post('/api/auth/resend-verification', { email });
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

export async function requestPasswordReset(email) {
  const response = await apiClient.post('/api/auth/forgot-password', { email });
  return response.data.data || response.data;
}

export async function verifyPasswordResetOtp({ email, otp }) {
  const response = await apiClient.post('/api/auth/verify-reset-otp', { email, otp });
  return response.data.data || response.data;
}

export async function resetPassword({ resetToken, newPassword }) {
  const response = await apiClient.post('/api/auth/reset-password', {
    resetToken,
    newPassword
  });
  return response.data.data || response.data;
}

export async function changePassword({ currentPassword, newPassword }) {
  const response = await apiClient.post('/api/auth/change-password', {
    currentPassword,
    newPassword
  });
  return response.data.data;
}
