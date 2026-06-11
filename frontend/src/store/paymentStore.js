import { create } from 'zustand';

import {
  completeMockPayment,
  createPaymentOrder,
  failMockPayment,
  getPlans,
  getUserSubscription
} from '../services/paymentApi';

const usePaymentStore = create((set, get) => ({
  plans: [],
  selectedPlan: null,
  currentOrder: null,
  currentSubscription: null,
  checkout: null,
  loading: false,
  error: null,
  resultMessage: '',

  selectPlan(plan) {
    set({ selectedPlan: plan });
  },

  clearFeedback() {
    set({ error: null, resultMessage: '' });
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
      set({ error, loading: false });
      throw error;
    }
  },

  async createOrder({ userId, planCode }) {
    set({
      loading: true,
      error: null,
      resultMessage: '',
      currentOrder: null,
      checkout: null
    });
    try {
      const result = await createPaymentOrder({
        userId,
        planCode,
        provider: 'MOCK'
      });
      set({
        currentOrder: result.order,
        checkout: result.checkout,
        loading: false,
        resultMessage: `Mock order #${result.order.id} created.`
      });
      return result;
    } catch (error) {
      set({ error, loading: false });
      throw error;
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

  async loadSubscription(userId) {
    set({ loading: true, error: null, resultMessage: '' });
    try {
      const currentSubscription = await getUserSubscription(userId);
      set({ currentSubscription, loading: false });
      return currentSubscription;
    } catch (error) {
      set({ error, loading: false });
      throw error;
    }
  }
}));

export default usePaymentStore;
