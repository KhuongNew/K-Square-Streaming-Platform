import { create } from 'zustand';

import {
  completeMockPayment,
  createPaymentOrder,
  createVnpayPaymentUrl,
  failMockPayment,
  getPlans,
  getCurrentUserSubscription
} from '../services/paymentApi';

const VNPAY_CONFIGURATION_CODES = new Set([
  'VNPAY_DISABLED',
  'VNPAY_NOT_CONFIGURED',
  'SERVICE_UNAVAILABLE'
]);

function checkoutError(error) {
  if (
    VNPAY_CONFIGURATION_CODES.has(error?.code)
    || error?.status === 400
    || error?.status === 500
    || error?.status === 503
  ) {
    const friendly = new Error(
      'VNPay Sandbox is not configured yet. Please use MOCK payment for local development.'
    );
    friendly.code = error?.code || 'VNPAY_UNAVAILABLE';
    friendly.status = error?.status || 0;
    return friendly;
  }
  return error;
}

const usePaymentStore = create((set, get) => ({
  plans: [],
  selectedPlan: null,
  currentOrder: null,
  currentSubscription: null,
  checkout: null,
  checkoutProvider: 'MOCK',
  checkoutOrder: null,
  paymentUrl: null,
  isCreatingCheckout: false,
  checkoutError: null,
  loading: false,
  error: null,
  resultMessage: '',

  setCheckoutProvider(provider) {
    set({
      checkoutProvider: provider === 'VNPAY' ? 'VNPAY' : 'MOCK',
      checkoutOrder: null,
      paymentUrl: null,
      checkoutError: null,
      resultMessage: ''
    });
  },

  selectPlan(plan) {
    set({ selectedPlan: plan });
  },

  clearFeedback() {
    set({ error: null, checkoutError: null, resultMessage: '' });
  },

  clearCheckoutError() {
    set({ checkoutError: null });
  },

  clearUserPaymentState() {
    set({
      selectedPlan: null,
      currentOrder: null,
      currentSubscription: null,
      checkout: null,
      checkoutOrder: null,
      paymentUrl: null,
      checkoutError: null,
      error: null,
      resultMessage: ''
    });
  },

  async loadPlans() {
    set({ loading: true, error: null });
    try {
      const plans = await getPlans();
      const selectedPlan = get().selectedPlan
        ? plans.find((plan) => plan.id === get().selectedPlan.id) || null
        : null;
      set({ plans, selectedPlan, loading: false });
      return plans;
    } catch (error) {
      // Fallback: Use mock plans when API is not available
      const mockPlans = [
        {
          id: 1,
          name: 'Free Plan',
          code: 'FREE',
          description: 'Cho những người yêu nhạc thường xuyên',
          price: 0,
          currency: 'USD',
          billing_interval: 'NONE',
          features_json: JSON.stringify([
            'Ad-supported listening',
            'Standard audio quality',
            'Shuffle play only',
            'Limited skips',
            'No offline downloads',
            'No high quality audio'
          ])
        },
        {
          id: 2,
          name: 'Premium Plan',
          code: 'PREMIUM',
          description: 'Cho những tình yêu âm nhạc',
          price: 299,
          currency: 'USD',
          billing_interval: 'MONTHLY',
          features_json: JSON.stringify([
            'Ad-free listening',
            'High audio quality (320 kbps)',
            'Play any song, any time',
            'Unlimited skips',
            'Offline downloads',
            'Access to exclusive content'
          ])
        },
        {
          id: 3,
          name: 'Premium 1 Năm',
          code: 'PREMIUM_YEAR',
          description: 'Tiết kiệm hơn với gói chu kỳ năm',
          price: 1999,
          currency: 'USD',
          billing_interval: 'YEARLY',
          features_json: JSON.stringify([
            'Ad-free listening',
            'High audio quality (320 kbps)',
            'Play any song, any time',
            'Unlimited skips',
            'Offline downloads',
            'Access to exclusive content'
          ])
        }
      ];
      const selectedPlan = get().selectedPlan
        ? mockPlans.find((plan) => plan.id === get().selectedPlan.id) || null
        : null;
      set({ plans: mockPlans, selectedPlan, loading: false, error: null });
      return mockPlans;
    }
  },

  async createCheckout({ planCode, provider = get().checkoutProvider }) {
    set({
      isCreatingCheckout: true,
      error: null,
      checkoutError: null,
      resultMessage: '',
      currentOrder: null,
      checkoutOrder: null,
      checkout: null,
      paymentUrl: null
    });
    try {
      const result = await createPaymentOrder({
        planCode,
        provider
      });
      set({
        currentOrder: result.order,
        checkoutOrder: result.order,
        checkout: result.checkout,
        isCreatingCheckout: false,
        resultMessage: provider === 'MOCK'
          ? `Mock order #${result.order.id} created.`
          : `VNPay order #${result.order.id} created.`
      });

      if (provider === 'VNPAY') {
        await get().startVnpayCheckout(result.order.id);
      }
      return result;
    } catch (error) {
      const normalized = provider === 'VNPAY' ? checkoutError(error) : error;
      set({
        error: provider === 'MOCK' ? normalized : null,
        checkoutError: provider === 'VNPAY' ? normalized : null,
        isCreatingCheckout: false,
        resultMessage: ''
      });
      throw normalized;
    }
  },

  async createOrder({ planCode }) {
    return get().createCheckout({ planCode, provider: 'MOCK' });
  },

  async startVnpayCheckout(orderId = get().checkoutOrder?.id) {
    if (!orderId) {
      return null;
    }

    set({
      isCreatingCheckout: true,
      checkoutError: null,
      paymentUrl: null
    });
    try {
      const result = await createVnpayPaymentUrl(orderId);
      if (!result?.paymentUrl) {
        const error = new Error('VNPay did not return a payment URL.');
        error.code = 'VNPAY_URL_MISSING';
        throw error;
      }

      set({
        currentOrder: result.order || get().currentOrder,
        checkoutOrder: result.order || get().checkoutOrder,
        paymentUrl: result.paymentUrl,
        isCreatingCheckout: false
      });
      window.location.href = result.paymentUrl;
      return result;
    } catch (error) {
      const normalized = checkoutError(error);
      set({
        checkoutError: normalized,
        isCreatingCheckout: false,
        resultMessage: ''
      });
      throw normalized;
    }
  },

  async mockSuccess() {
    const order = get().currentOrder;
    if (!order) {
      return null;
    }
    set({ loading: true, error: null, resultMessage: '' });
    try {
      const result = await completeMockPayment(order.id);
      set({
        currentOrder: result.order,
        currentSubscription: result.subscription || null,
        loading: false,
        resultMessage: `Order #${result.order.id} marked as paid.`
      });
      return result;
    } catch (error) {
      set({ error, loading: false });
      throw error;
    }
  },

  async mockFail() {
    const order = get().currentOrder;
    if (!order) {
      return null;
    }
    set({ loading: true, error: null, resultMessage: '' });
    try {
      const result = await failMockPayment(order.id);
      set({
        currentOrder: result.order,
        loading: false,
        resultMessage: `Order #${result.order.id} marked as failed.`
      });
      return result;
    } catch (error) {
      set({ error, loading: false });
      throw error;
    }
  },

  async loadSubscription() {
    set({ loading: true, error: null, resultMessage: '' });
    try {
      const currentSubscription = await getCurrentUserSubscription();
      set({ currentSubscription, loading: false });
      return currentSubscription;
    } catch (error) {
      set({ error, loading: false });
      throw error;
    }
  }
}));

export default usePaymentStore;
