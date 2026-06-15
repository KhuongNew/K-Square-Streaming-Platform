const assert = require('node:assert/strict');
const test = require('node:test');
const { VNPay } = require('vnpay');

const {
  createVnpayClient,
  paymentEndpointConfig,
  signingDiagnostic
} = require('../src/clients/vnpay.client');
const {
  fixtureConfig,
  signedCallback
} = require('./helpers/vnpayFixtures');

function paymentData() {
  return {
    vnp_Amount: 50000,
    vnp_IpAddr: '203.0.113.10',
    vnp_TxnRef: 'ORDTEST0001',
    vnp_OrderInfo: 'Thanh toan don hang ORDTEST0001',
    vnp_ReturnUrl: 'https://demo.example/api/payment/vnpay/return',
    vnp_CreateDate: 20260615120000,
    vnp_ExpireDate: 20260615121500
  };
}

test('client validates credentials without exposing the secret', () => {
  assert.throws(
    () => createVnpayClient({ ...fixtureConfig, tmnCode: '' }),
    (error) => error.code === 'VNPAY_NOT_CONFIGURED'
      && !error.message.includes(fixtureConfig.hashSecret)
  );
});

test('payment endpoint is split into base host and one endpoint path', () => {
  assert.deepEqual(paymentEndpointConfig(fixtureConfig.paymentUrl), {
    origin: 'https://sandbox.vnpayment.vn',
    paymentEndpoint: 'paymentv2/vpcpay.html'
  });
});

test('payment URL passes VND to the package and multiplies exactly once', () => {
  const originalBuildPaymentUrl = VNPay.prototype.buildPaymentUrl;
  let packageInput;
  VNPay.prototype.buildPaymentUrl = function capturePackageInput(data, options) {
    packageInput = data;
    return originalBuildPaymentUrl.call(this, data, options);
  };

  try {
    const client = createVnpayClient(fixtureConfig);
    const url = new URL(client.buildPaymentUrl(paymentData()));

    assert.equal(packageInput.vnp_Amount, 50000);
    assert.equal(url.origin, 'https://sandbox.vnpayment.vn');
    assert.equal(url.pathname, '/paymentv2/vpcpay.html');
    assert.equal(url.searchParams.get('vnp_Amount'), '5000000');
    assert.equal(url.searchParams.get('vnp_TxnRef'), 'ORDTEST0001');
    assert.equal(
      url.searchParams.get('vnp_ReturnUrl'),
      'https://demo.example/api/payment/vnpay/return'
    );
    assert.equal(url.searchParams.get('vnp_Locale'), 'vn');
    assert.equal(url.searchParams.get('vnp_OrderType'), 'other');
  } finally {
    VNPay.prototype.buildPaymentUrl = originalBuildPaymentUrl;
  }
});

test('valid Return and IPN queries verify while tampering fails', () => {
  const client = createVnpayClient(fixtureConfig);
  const query = signedCallback();

  const returnResult = client.verifyReturnUrl(query);
  const ipnResult = client.verifyIpnCall(query);
  assert.equal(returnResult.isVerified, true);
  assert.equal(returnResult.isSuccess, true);
  assert.equal(returnResult.vnp_Amount, 50000);
  assert.equal(ipnResult.isVerified, true);
  assert.equal(ipnResult.isSuccess, true);
  assert.equal(ipnResult.vnp_Amount, 50000);

  const tampered = { ...query, vnp_OrderInfo: `${query.vnp_OrderInfo}X` };
  assert.equal(client.verifyReturnUrl(tampered).isVerified, false);
});

test('diagnostic canonical data has parity with package-generated hash', () => {
  const paymentUrl = createVnpayClient(fixtureConfig).buildPaymentUrl(paymentData());
  const diagnostic = signingDiagnostic(paymentUrl, fixtureConfig.hashSecret);

  assert.equal(diagnostic.parityMatches, true);
  assert.equal(diagnostic.txnRef, 'ORDTEST0001');
  assert.ok(diagnostic.stringData.includes('vnp_Amount=5000000'));
  assert.ok(!JSON.stringify(diagnostic).includes(fixtureConfig.hashSecret));
});

test('debug diagnostic never logs the secure secret', () => {
  const entries = [];
  const client = createVnpayClient(
    { ...fixtureConfig, debugSigning: true },
    { logger: { info: (...args) => entries.push(args) } }
  );

  client.buildPaymentUrl(paymentData());
  const output = JSON.stringify(entries);
  assert.ok(output.includes('ORDTEST0001'));
  assert.ok(!output.includes(fixtureConfig.hashSecret));
});
