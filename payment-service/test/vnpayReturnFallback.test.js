const assert = require('node:assert/strict');
const test = require('node:test');

const paymentRepository = require('../src/repositories/payment.repository');
const { signParams } = require('../src/utils/vnpaySignature');

const SECRET = 'test_secret';

function clearVnpayModules() {
  for (const key of Object.keys(require.cache)) {
    const normalized = key.replace(/\\/g, '/');
    if (normalized.includes('payment-service') && (
      normalized.endsWith('src/services/vnpay.service.js')
      || normalized.endsWith('src/config/vnpay.js')
    )) {
      delete require.cache[key];
    }
  }
}

function loadService({ demoConfirmOnReturn }) {
  process.env.VNPAY_ENABLED = 'true';
  process.env.VNPAY_DEMO_CONFIRM_ON_RETURN = demoConfirmOnReturn ? 'true' : 'false';
  process.env.NODE_ENV = process.env.NODE_ENV || 'test';
  process.env.VNPAY_TMN_CODE = 'TESTTMN';
  process.env.VNPAY_HASH_SECRET = SECRET;
  process.env.PUBLIC_FRONTEND_PAYMENT_RESULT_URL = 'http://frontend.test/subscription';
  clearVnpayModules();
  return require('../src/services/vnpay.service');
}

function signedQuery(overrides = {}) {
  const params = {
    vnp_TxnRef: 'ORD123',
    vnp_Amount: '5000000',
    vnp_ResponseCode: '00',
    vnp_TransactionStatus: '00',
    vnp_TransactionNo: 'VNP123',
    vnp_BankCode: 'NCB',
    vnp_PayDate: '20260617120000',
    ...overrides
  };
  return {
    ...params,
    vnp_SecureHash: signParams(params, SECRET)
  };
}

function createState() {
  return {
    order: {
      id: 7,
      order_code: 'ORD123',
      user_id: 42,
      plan_id: 3,
      amount: 50000,
      currency: 'VND',
      provider: 'VNPAY',
      status: 'PENDING',
      duration_days: 30
    },
    transaction: {
      id: 9,
      order_id: 7,
      provider: 'VNPAY',
      status: 'PENDING',
      amount: 50000,
      currency: 'VND'
    },
    callbacks: [],
    subscriptions: [],
    operations: []
  };
}

function installRepositoryMocks(t, state) {
  const originals = { ...paymentRepository };
  t.after(() => {
    Object.assign(paymentRepository, originals);
    clearVnpayModules();
  });

  paymentRepository.withTransaction = async (callback) => callback({});
  paymentRepository.findOrderByCode = async (code) => (
    code === state.order.order_code ? state.order : null
  );
  paymentRepository.findLatestTransactionByOrderId = async () => state.transaction;
  paymentRepository.createCallback = async (values) => {
    state.callbacks.push(values);
  };
  paymentRepository.markOrderPaid = async (orderId, providerReference) => {
    state.operations.push(['markOrderPaid', orderId, providerReference]);
    state.order.status = 'PAID';
    state.order.provider_order_reference = providerReference;
  };
  paymentRepository.updateVnpayTransaction = async (transactionId, values) => {
    state.operations.push(['updateVnpayTransaction', transactionId, values.status]);
    state.transaction.status = values.status;
    state.transaction.provider_transaction_reference = values.providerReference;
    state.transaction.response_metadata = values.metadata;
  };
  paymentRepository.findSubscriptionByOrderId = async () => (
    state.subscriptions.find((subscription) => subscription.sourceOrderId === state.order.id) || null
  );
  paymentRepository.cancelActiveSubscriptions = async (userId) => {
    state.operations.push(['cancelActiveSubscriptions', userId]);
  };
  paymentRepository.createSubscription = async (values) => {
    state.operations.push(['createSubscription', values.sourceOrderId]);
    state.subscriptions.push(values);
  };
  paymentRepository.markOrderFailed = async (orderId, reason) => {
    state.operations.push(['markOrderFailed', orderId, reason]);
    state.order.status = 'FAILED';
  };
}

function redirectStatus(url) {
  return new URL(url).searchParams.get('status');
}

test('demo flag disabled preserves pending-confirmation Return behavior', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const service = loadService({ demoConfirmOnReturn: false });

  const redirect = await service.handleReturn(signedQuery());

  assert.equal(redirectStatus(redirect), 'PENDING_CONFIRMATION');
  assert.equal(state.order.status, 'PENDING');
  assert.equal(state.subscriptions.length, 0);
});

test('demo Return fallback remains disabled in production mode', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => {
    process.env.NODE_ENV = previousNodeEnv;
  });
  const service = loadService({ demoConfirmOnReturn: true });

  const redirect = await service.handleReturn(signedQuery());

  assert.equal(redirectStatus(redirect), 'PENDING_CONFIRMATION');
  assert.equal(state.order.status, 'PENDING');
  assert.equal(state.subscriptions.length, 0);
});

test('valid signed successful Return finalizes payment when demo flag is enabled', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const service = loadService({ demoConfirmOnReturn: true });

  const redirect = await service.handleReturn(signedQuery());

  assert.equal(redirectStatus(redirect), 'SUCCESS');
  assert.equal(state.order.status, 'PAID');
  assert.equal(state.transaction.status, 'SUCCEEDED');
  assert.equal(state.subscriptions.length, 1);
  assert.equal(state.callbacks[0].eventKey.startsWith('RETURN_DEMO_FALLBACK:'), true);
});

test('invalid Return signature is rejected and does not finalize', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const service = loadService({ demoConfirmOnReturn: true });
  const query = signedQuery();
  const replacement = query.vnp_SecureHash.endsWith('0') ? '1' : '0';
  query.vnp_SecureHash = `${query.vnp_SecureHash.slice(0, -1)}${replacement}`;

  const redirect = await service.handleReturn(query);

  assert.equal(redirectStatus(redirect), 'INVALID_SIGNATURE');
  assert.equal(state.order.status, 'PENDING');
  assert.equal(state.subscriptions.length, 0);
});

test('amount mismatch is rejected and does not finalize', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const service = loadService({ demoConfirmOnReturn: true });

  const redirect = await service.handleReturn(signedQuery({ vnp_Amount: '4000000' }));

  assert.equal(redirectStatus(redirect), 'AMOUNT_MISMATCH');
  assert.equal(state.order.status, 'PENDING');
  assert.equal(state.subscriptions.length, 0);
});

test('failed VNPay status does not activate premium', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const service = loadService({ demoConfirmOnReturn: true });

  const redirect = await service.handleReturn(signedQuery({
    vnp_ResponseCode: '24',
    vnp_TransactionStatus: '02'
  }));

  assert.equal(redirectStatus(redirect), 'FAILED');
  assert.equal(state.order.status, 'PENDING');
  assert.equal(state.subscriptions.length, 0);
});

test('repeated successful Return is idempotent', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const service = loadService({ demoConfirmOnReturn: true });
  const query = signedQuery();

  await service.handleReturn(query);
  await service.handleReturn(query);

  assert.equal(state.order.status, 'PAID');
  assert.equal(state.transaction.status, 'SUCCEEDED');
  assert.equal(state.subscriptions.length, 1);
  assert.equal(
    state.operations.filter((operation) => operation[0] === 'createSubscription').length,
    1
  );
});

test('Return fallback followed by valid IPN is idempotent and returns success', async (t) => {
  const state = createState();
  installRepositoryMocks(t, state);
  const service = loadService({ demoConfirmOnReturn: true });
  const query = signedQuery();

  await service.handleReturn(query);
  const ipnResult = await service.handleIpn(query);

  assert.deepEqual(ipnResult, { RspCode: '00', Message: 'Confirm success' });
  assert.equal(state.subscriptions.length, 1);
  assert.equal(
    state.operations.filter((operation) => operation[0] === 'createSubscription').length,
    1
  );
});
