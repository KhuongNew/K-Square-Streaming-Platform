const paymentService = require('../services/payment.service');

async function listPlans(req, res, next) {
  try {
    const plans = await paymentService.listPlans();
    res.json({ data: { plans } });
  } catch (error) {
    next(error);
  }
}

async function createOrder(req, res, next) {
  try {
    const result = await paymentService.createOrder(req.body, req.user.id);
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function getOrder(req, res, next) {
  try {
    const order = await paymentService.getOrder(req.params.id, req.user.id);
    res.json({ data: { order } });
  } catch (error) {
    next(error);
  }
}

async function mockSuccess(req, res, next) {
  try {
    const result = await paymentService.completeMockOrder(req.params.id, req.user.id);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function mockFail(req, res, next) {
  try {
    const result = await paymentService.failMockOrder(req.params.id, req.user.id);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function getUserSubscription(req, res, next) {
  try {
    const subscription = await paymentService.getActiveSubscription(req.params.userId);
    res.json({ data: { subscription } });
  } catch (error) {
    next(error);
  }
}

async function getCurrentUserSubscription(req, res, next) {
  try {
    const subscription = await paymentService.getActiveSubscription(req.user.id);
    res.json({ data: { subscription } });
  } catch (error) {
    next(error);
  }
}

async function getCurrentUserEntitlements(req, res, next) {
  try {
    const entitlements = await paymentService.getEntitlements(req.user.id);
    res.json({ data: { entitlements } });
  } catch (error) {
    next(error);
  }
}

async function getCurrentUserPaymentHistory(req, res, next) {
  try {
    const transactions = await paymentService.getUserPaymentHistory(req.user.id, req.query.limit);
    res.json({ data: { transactions } });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listPlans,
  createOrder,
  getOrder,
  mockSuccess,
  mockFail,
  getUserSubscription,
  getCurrentUserSubscription,
  getCurrentUserEntitlements,
  getCurrentUserPaymentHistory
};
