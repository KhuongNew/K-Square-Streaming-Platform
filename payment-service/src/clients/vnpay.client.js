const {
  VNPay,
  HashAlgorithm,
  ProductCode,
  VnpCurrCode,
  VnpLocale,
  calculateSecureHash,
  ignoreLogger
} = require('vnpay');

const SANDBOX_ORIGIN = 'https://sandbox.vnpayment.vn';
const DEFAULT_PAYMENT_PATH = 'paymentv2/vpcpay.html';

function createClientError(message) {
  const error = new Error(message);
  error.code = 'VNPAY_NOT_CONFIGURED';
  return error;
}

function paymentEndpointConfig(paymentUrl) {
  let parsed;
  try {
    parsed = new URL(paymentUrl);
  } catch {
    throw createClientError('VNPay payment URL is invalid');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw createClientError('VNPay payment URL must use HTTP or HTTPS');
  }

  return {
    origin: parsed.origin,
    paymentEndpoint: parsed.pathname.replace(/^\/+/, '') || DEFAULT_PAYMENT_PATH
  };
}

function assertClientConfig(config) {
  if (!config?.tmnCode || !config?.hashSecret) {
    throw createClientError('VNPay merchant credentials are not configured');
  }
}

function normalizeLocale(value) {
  return String(value || '').toLowerCase() === VnpLocale.EN
    ? VnpLocale.EN
    : VnpLocale.VN;
}

function normalizeOrderType(value) {
  const configured = String(value || '');
  return Object.values(ProductCode).includes(configured)
    ? configured
    : ProductCode.Other;
}

function signingDiagnostic(paymentUrl, secureSecret) {
  const parsed = new URL(paymentUrl);
  const generatedHash = parsed.searchParams.get('vnp_SecureHash') || '';
  parsed.searchParams.delete('vnp_SecureHash');
  parsed.searchParams.delete('vnp_SecureHashType');
  const stringData = parsed.searchParams.toString();
  const parityHash = calculateSecureHash({
    secureSecret,
    data: stringData,
    hashAlgorithm: HashAlgorithm.SHA512,
    bufferEncode: 'utf-8'
  });

  return {
    tmnCode: parsed.searchParams.get('vnp_TmnCode') || '',
    txnRef: parsed.searchParams.get('vnp_TxnRef') || '',
    createDate: parsed.searchParams.get('vnp_CreateDate') || '',
    stringData,
    generatedHash,
    parityMatches: generatedHash === parityHash,
    paymentEndpoint: `${parsed.origin}${parsed.pathname}`
  };
}

function createVnpayClient(config, { logger = console } = {}) {
  assertClientConfig(config);
  const endpoint = paymentEndpointConfig(config.paymentUrl);
  const instance = new VNPay({
    tmnCode: config.tmnCode,
    secureSecret: config.hashSecret,
    vnpayHost: endpoint.origin,
    testMode: endpoint.origin === SANDBOX_ORIGIN,
    hashAlgorithm: HashAlgorithm.SHA512,
    enableLog: false,
    loggerFn: ignoreLogger,
    vnp_CurrCode: VnpCurrCode.VND,
    vnp_Locale: normalizeLocale(config.locale),
    vnp_OrderType: normalizeOrderType(config.orderType),
    endpoints: {
      paymentEndpoint: endpoint.paymentEndpoint
    }
  });

  return {
    buildPaymentUrl(data) {
      const paymentUrl = instance.buildPaymentUrl({
        ...data,
        vnp_Amount: Number(data.vnp_Amount),
        vnp_Locale: normalizeLocale(data.vnp_Locale || config.locale),
        vnp_OrderType: normalizeOrderType(data.vnp_OrderType || config.orderType)
      });

      if (config.debugSigning) {
        const diagnostic = signingDiagnostic(paymentUrl, config.hashSecret);
        logger.info('[VNPay signing diagnostic]', diagnostic);
      }
      return paymentUrl;
    },
    verifyReturnUrl(query) {
      return instance.verifyReturnUrl(query);
    },
    verifyIpnCall(query) {
      return instance.verifyIpnCall(query);
    }
  };
}

module.exports = {
  createVnpayClient,
  paymentEndpointConfig,
  signingDiagnostic
};
