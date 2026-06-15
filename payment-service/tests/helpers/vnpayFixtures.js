const {
  HashAlgorithm,
  buildPaymentUrlSearchParams,
  calculateSecureHash
} = require('vnpay');

const fixtureConfig = {
  tmnCode: 'TESTTMN',
  hashSecret: 'fixture-secret-that-is-not-a-real-credential',
  paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
  locale: 'vn',
  orderType: 'other',
  debugSigning: false
};

function signedCallback(overrides = {}) {
  const query = {
    vnp_Amount: '5000000',
    vnp_BankCode: 'NCB',
    vnp_OrderInfo: 'Thanh toan don hang ORDTEST0001',
    vnp_PayDate: '20260615120500',
    vnp_ResponseCode: '00',
    vnp_TmnCode: fixtureConfig.tmnCode,
    vnp_TransactionNo: '12345678',
    vnp_TransactionStatus: '00',
    vnp_TxnRef: 'ORDTEST0001',
    ...overrides
  };
  const stringData = buildPaymentUrlSearchParams(query).toString();
  query.vnp_SecureHash = calculateSecureHash({
    secureSecret: fixtureConfig.hashSecret,
    data: stringData,
    hashAlgorithm: HashAlgorithm.SHA512,
    bufferEncode: 'utf-8'
  });
  return query;
}

module.exports = {
  fixtureConfig,
  signedCallback
};
