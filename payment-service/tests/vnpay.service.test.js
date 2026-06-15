const assert = require('node:assert/strict');
const test = require('node:test');

process.env.VNPAY_ENABLED = 'true';
process.env.VNPAY_TMN_CODE = 'TESTTMN';
process.env.VNPAY_HASH_SECRET = 'fixture-secret-that-is-not-a-real-credential';
process.env.VNPAY_PAYMENT_URL = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
process.env.VNPAY_RETURN_URL = 'https://demo.example/api/payment/vnpay/return';

const repository = require('../src/repositories/payment.repository');
const vnpayService = require('../src/services/vnpay.service');
const { signedCallback } = require('./helpers/vnpayFixtures');

const originalRepository = { ...repository };

function order(overrides = {}) {
  return {
    id: 10,
    order_code: 'ORDTEST0001',
    user_id: 7,
    plan_id: 2,
    amount: '50000.00',
    currency: 'VND',
    provider: 'VNPAY',
    status: 'PENDING',
    duration_days: 30,
    ...overrides
  };
}

function installRepository(state) {
  repository.withTransaction = async (callback) => callback({});
  repository.findOrderByCode = async () => state.order;
  repository.findLatestTransactionByOrderId = async () => state.transaction;
  repository.createCallback = async (values) => state.callbacks.push(values);
  repository.markOrderPaid = async () => {
    state.markPaid += 1;
    state.order.status = 'PAID';
  };
  repository.markOrderFailed = async () => {
    state.markFailed += 1;
    state.order.status = 'FAILED';
  };
  repository.updateVnpayTransaction = async () => {
    state.updateTransaction += 1;
  };
  repository.findSubscriptionByOrderId = async () => (
    state.subscriptionCreated ? { id: 1 } : null
  );
  repository.cancelActiveSubscriptions = async () => {
    state.cancelSubscriptions += 1;
  };
  repository.createSubscription = async () => {
    state.createSubscription += 1;
    state.subscriptionCreated = true;
  };
}

function createState(overrides = {}) {
  return {
    order: order(),
    transaction: { id: 20, status: 'PENDING' },
    callbacks: [],
    markPaid: 0,
    markFailed: 0,
    updateTransaction: 0,
    cancelSubscriptions: 0,
    createSubscription: 0,
    subscriptionCreated: false,
    ...overrides
  };
}

test.afterEach(() => {
  Object.assign(repository, originalRepository);
});

test('payment URL maps the current order reference and VND amount', async () => {
  const currentOrder = order();
  let transactionMetadata;
  repository.withTransaction = async (callback) => callback({});
  repository.findOrderById = async () => currentOrder;
  repository.findPendingTransactionByOrderId = async () => ({ id: 20 });
  repository.updateOrderExpiry = async () => {};
  repository.updatePendingTransactionMetadata = async (id, metadata) => {
    transactionMetadata = metadata;
  };

  const result = await vnpayService.createPaymentUrl(10, '::ffff:203.0.113.10', 7);
  const url = new URL(result.paymentUrl);

  assert.equal(url.searchParams.get('vnp_TxnRef'), currentOrder.order_code);
  assert.equal(url.searchParams.get('vnp_Amount'), '5000000');
  assert.equal(
    url.searchParams.get('vnp_ReturnUrl'),
    'https://demo.example/api/payment/vnpay/return'
  );
  assert.equal(transactionMetadata.amount, '5000000');
});

test('verified Return callback redirects without activating subscription', async () => {
  const state = createState();
  installRepository(state);
  repository.findOrderByCode = async () => state.order;
  repository.findLatestTransactionByOrderId = async () => state.transaction;

  const redirectUrl = new URL(await vnpayService.handleReturn(signedCallback()));

  assert.equal(redirectUrl.searchParams.get('orderId'), '10');
  assert.equal(redirectUrl.searchParams.get('status'), 'PENDING_CONFIRMATION');
  assert.equal(state.markPaid, 0);
  assert.equal(state.createSubscription, 0);
});

test('IPN rejects amount mismatch without activating subscription', async () => {
  const state = createState();
  installRepository(state);

  const result = await vnpayService.handleIpn(
    signedCallback({ vnp_Amount: '5100000' })
  );

  assert.deepEqual(result, { RspCode: '04', Message: 'Invalid amount' });
  assert.equal(state.markPaid, 0);
  assert.equal(state.createSubscription, 0);
});

test('IPN rejects an invalid package checksum', async () => {
  const state = createState();
  installRepository(state);
  const query = signedCallback();
  query.vnp_OrderInfo = `${query.vnp_OrderInfo} tampered`;

  const result = await vnpayService.handleIpn(query);

  assert.deepEqual(result, { RspCode: '97', Message: 'Invalid signature' });
  assert.equal(state.markPaid, 0);
  assert.equal(state.createSubscription, 0);
});

test('IPN rejects an unknown order', async () => {
  const state = createState({ order: null });
  installRepository(state);

  const result = await vnpayService.handleIpn(signedCallback());

  assert.deepEqual(result, { RspCode: '01', Message: 'Order not found' });
  assert.equal(state.createSubscription, 0);
});

test('IPN compares verified VND amount to order amount and activates only once', async () => {
  const state = createState();
  installRepository(state);

  const first = await vnpayService.handleIpn(signedCallback());
  const second = await vnpayService.handleIpn(signedCallback());

  assert.deepEqual(first, { RspCode: '00', Message: 'Confirm success' });
  assert.deepEqual(second, { RspCode: '02', Message: 'Order already confirmed' });
  assert.equal(state.markPaid, 1);
  assert.equal(state.createSubscription, 1);
});

test('failed payment never activates entitlement', async () => {
  const state = createState();
  installRepository(state);

  const result = await vnpayService.handleIpn(signedCallback({
    vnp_ResponseCode: '24',
    vnp_TransactionStatus: '02'
  }));

  assert.deepEqual(result, { RspCode: '00', Message: 'Confirm success' });
  assert.equal(state.markFailed, 1);
  assert.equal(state.createSubscription, 0);
});
