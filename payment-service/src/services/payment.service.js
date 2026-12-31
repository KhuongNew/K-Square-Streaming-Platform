const crypto = require('crypto');

const vnpayConfig = require('../config/vnpay');
const paymentRepository = require('../repositories/payment.repository');
const {
  validateOrderId,
  validateUserId,
  validateCreateOrderPayload
} = require('../validators/payment.validator');

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function createReference(prefix) {
  const safePrefix = String(prefix).replace(/[^A-Za-z0-9]/g, '');

  return `${safePrefix}${crypto.randomUUID().replace(/-/g, '')}`.toUpperCase();
}

function buildCheckout(order) {
  if (order.provider === 'VNPAY') {
    return {
      provider: 'VNPAY',
      available: vnpayConfig.enabled,
      paymentUrlEndpoint: `/api/payment/orders/${order.id}/vnpay-url`,
      message: vnpayConfig.enabled ? null : 'VNPay integration is disabled'
    };
  }
  if (order.provider !== 'MOCK') {
    return {
      provider: order.provider,
      available: false,
      message: `${order.provider} checkout is not implemented`
    };
  }

  return {
    provider: 'MOCK',
    available: true,
    mode: 'development',
    successEndpoint: `/api/payment/orders/${order.id}/mock-success`,
    failEndpoint: `/api/payment/orders/${order.id}/mock-fail`
  };
}

async function listPlans() {
  return paymentRepository.listActivePlans();
}

async function createOrder(payload, authenticatedUserId) {
  const value = validateCreateOrderPayload(payload, authenticatedUserId);

  return paymentRepository.withTransaction(async (connection) => {
    const plan = await paymentRepository.findActivePlanByCode(value.planCode, connection);
    if (!plan) {
      throw createHttpError(404, 'Active payment plan not found', 'PLAN_NOT_FOUND');
    }

    const orderId = await paymentRepository.createOrder({
      orderCode: createReference('ord'),
      userId: value.userId,
      planId: plan.id,
      amount: plan.price,
      currency: plan.currency,
      provider: value.provider
    }, connection);

    await paymentRepository.createInitialTransaction({
      orderId,
      provider: value.provider,
      amount: plan.price,
      currency: plan.currency
    }, connection);

    const order = await paymentRepository.findOrderById(orderId, connection);
    return {
      order,
      checkout: buildCheckout(order)
    };
  });
}

async function getOrder(id, authenticatedUserId) {
  const orderId = validateOrderId(id);
  const order = await paymentRepository.findOrderById(orderId);
  if (!order) {
    throw createHttpError(404, 'Payment order not found', 'ORDER_NOT_FOUND');
  }
  assertOrderOwner(order, authenticatedUserId);
  return order;
}

function assertMockOrder(order) {
  if (order.provider !== 'MOCK') {
    throw createHttpError(
      409,
      'Mock transitions are only available for MOCK payment orders',
      'MOCK_PROVIDER_REQUIRED'
    );
  }
}

function assertOrderOwner(order, authenticatedUserId) {
  if (Number(order.user_id) !== Number(authenticatedUserId)) {
    throw createHttpError(
      403,
      'You do not have access to this payment order',
      'FORBIDDEN'
    );
  }
}

async function completeMockOrder(id, authenticatedUserId) {
  const orderId = validateOrderId(id);

  return paymentRepository.withTransaction(async (connection) => {
    const order = await paymentRepository.findOrderById(orderId, connection, true);
    if (!order) {
      throw createHttpError(404, 'Payment order not found', 'ORDER_NOT_FOUND');
    }
    assertOrderOwner(order, authenticatedUserId);
    assertMockOrder(order);

    if (order.status === 'PAID') {
      return {
        order,
        subscription: await paymentRepository.findSubscriptionByOrderId(orderId, connection)
      };
    }
    if (order.status !== 'PENDING') {
      throw createHttpError(
        409,
        `Order cannot be paid from ${order.status} status`,
        'ORDER_NOT_PENDING'
      );
    }

    const transaction = await paymentRepository.findPendingTransactionByOrderId(orderId, connection);
    if (!transaction) {
      throw createHttpError(409, 'Pending transaction not found', 'TRANSACTION_NOT_FOUND');
    }

    const providerReference = createReference('mock_tx');
    await paymentRepository.markOrderPaid(orderId, providerReference, connection);
    await paymentRepository.markTransactionSucceeded(
      transaction.id,
      providerReference,
      connection
    );
    await paymentRepository.cancelActiveSubscriptions(order.user_id, connection);

    await paymentRepository.createSubscription({
      userId: order.user_id,
      planId: order.plan_id,
      sourceOrderId: order.id,
      durationDays: order.duration_days,
      providerReference
    }, connection);

    const callbackPayload = JSON.stringify({
      event: 'MOCK_PAYMENT_SUCCEEDED',
      orderId,
      providerReference
    });
    await paymentRepository.createCallback({
      orderId,
      transactionId: transaction.id,
      eventKey: `mock-success-${orderId}`,
      payloadJson: callbackPayload
    }, connection);

    return {
      order: await paymentRepository.findOrderById(orderId, connection),
      subscription: await paymentRepository.findSubscriptionByOrderId(orderId, connection)
    };
  });
}

async function failMockOrder(id, authenticatedUserId) {
  const orderId = validateOrderId(id);

  return paymentRepository.withTransaction(async (connection) => {
    const order = await paymentRepository.findOrderById(orderId, connection, true);
    if (!order) {
      throw createHttpError(404, 'Payment order not found', 'ORDER_NOT_FOUND');
    }
    assertOrderOwner(order, authenticatedUserId);
    assertMockOrder(order);

    if (order.status === 'FAILED') {
      return { order };
    }
    if (order.status !== 'PENDING') {
      throw createHttpError(
        409,
        `Order cannot fail from ${order.status} status`,
        'ORDER_NOT_PENDING'
      );
    }

    const transaction = await paymentRepository.findPendingTransactionByOrderId(orderId, connection);
    if (!transaction) {
      throw createHttpError(409, 'Pending transaction not found', 'TRANSACTION_NOT_FOUND');
    }

    const reason = 'Mock payment failure';
    await paymentRepository.markOrderFailed(orderId, reason, connection);
    await paymentRepository.markTransactionFailed(transaction.id, reason, connection);

    const callbackPayload = JSON.stringify({
      event: 'MOCK_PAYMENT_FAILED',
      orderId,
      reason
    });
    await paymentRepository.createCallback({
      orderId,
      transactionId: transaction.id,
      eventKey: `mock-fail-${orderId}`,
      payloadJson: callbackPayload
    }, connection);

    return {
      order: await paymentRepository.findOrderById(orderId, connection)
    };
  });
}

async function getActiveSubscription(userIdValue) {
  const userId = validateUserId(userIdValue);
  return paymentRepository.findActiveSubscriptionByUserId(userId);
}

async function getEntitlements(userIdValue) {
  const subscription = await getActiveSubscription(userIdValue);
  const planCode = String(subscription?.plan_code || '').toUpperCase();
  const premium = Boolean(
    subscription
    && (planCode === 'PREMIUM'
      || planCode === 'PREMIUM_YEAR'
      || planCode === 'PREMIUM_MONTHLY'
      || planCode === 'PREMIUM_YEARLY'
      || planCode.startsWith('PREMIUM_'))
  );

  return {
    premium,
    planCode: premium ? subscription.plan_code : null,
    subscriptionStatus: subscription ? subscription.status : null,
    currentPeriodEnd: subscription ? subscription.current_period_end : null
  };
}

async function getUserPaymentHistory(userIdValue, limit = 50) {
  const userId = validateUserId(userIdValue);
  return paymentRepository.listUserPaymentHistory(userId, limit);
}

module.exports = {
  listPlans,
  createOrder,
  getOrder,
  completeMockOrder,
  failMockOrder,
  getActiveSubscription,
  getEntitlements,
  getUserPaymentHistory
};
