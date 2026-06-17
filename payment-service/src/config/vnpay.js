function enabled(value) {
  return String(value || '').trim().toLowerCase() === 'true';
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

module.exports = {
  enabled: enabled(process.env.VNPAY_ENABLED),
  demoConfirmOnReturn: process.env.NODE_ENV !== 'production'
    && enabled(process.env.VNPAY_DEMO_CONFIRM_ON_RETURN),
  tmnCode: String(process.env.VNPAY_TMN_CODE || '').trim(),
  hashSecret: String(process.env.VNPAY_HASH_SECRET || '').trim(),
  paymentUrl: String(
    process.env.VNPAY_PAYMENT_URL
      || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html'
  ).trim(),
  returnUrl: String(
    process.env.VNPAY_RETURN_URL
      || 'http://localhost:4000/api/payment/vnpay/return'
  ).trim(),
  ipnUrl: String(
    process.env.VNPAY_IPN_URL
      || 'http://localhost:4000/api/payment/vnpay/ipn'
  ).trim(),
  locale: String(process.env.VNPAY_LOCALE || 'vn').trim(),
  currencyCode: String(process.env.VNPAY_CURR_CODE || 'VND').trim().toUpperCase(),
  orderType: String(process.env.VNPAY_ORDER_TYPE || 'other').trim(),
  expireMinutes: positiveInteger(process.env.VNPAY_EXPIRE_MINUTES, 15),
  frontendResultUrl: String(
    process.env.PUBLIC_FRONTEND_PAYMENT_RESULT_URL
      || 'http://localhost:5173/subscription'
  ).trim()
};
