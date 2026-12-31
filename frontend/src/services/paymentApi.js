import apiClient from './apiClient';

export async function getPlans() {
  const response = await apiClient.get('/api/payment/plans');
  return response.data.data.plans;
}

export async function createPaymentOrder(payload) {
  const response = await apiClient.post('/api/payment/orders', payload);
  return response.data.data;
}

export async function createVnpayPaymentUrl(orderId) {
  const response = await apiClient.post(
    `/api/payment/orders/${orderId}/vnpay-url`
  );
  return response.data.data;
}

export async function getPaymentOrder(id) {
  const response = await apiClient.get(`/api/payment/orders/${id}`);
  return response.data.data.order;
}

export async function completeMockPayment(id) {
  const response = await apiClient.post(`/api/payment/orders/${id}/mock-success`);
  return response.data.data;
}

export async function failMockPayment(id) {
  const response = await apiClient.post(`/api/payment/orders/${id}/mock-fail`);
  return response.data.data;
}

export async function getCurrentUserSubscription() {
  const response = await apiClient.get('/api/payment/users/me/subscription');
  return response.data.data.subscription;
}

export async function getCurrentUserEntitlements() {
  const response = await apiClient.get('/api/payment/users/me/entitlements');
  return response.data.data.entitlements;
}

export async function getCurrentUserPaymentHistory(limit = 50) {
  const response = await apiClient.get('/api/payment/users/me/history', { params: { limit } });
  return response.data.data.transactions || [];
}
