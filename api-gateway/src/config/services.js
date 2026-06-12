function normalizeUrl(value) {
  return value.replace(/\/+$/, '');
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

module.exports = {
  authServiceUrl: normalizeUrl(process.env.AUTH_SERVICE_URL || 'http://localhost:4001'),
  mediaCoreServiceUrl: normalizeUrl(
    process.env.MEDIA_CORE_SERVICE_URL || 'http://localhost:4002'
  ),
  paymentServiceUrl: normalizeUrl(
    process.env.PAYMENT_SERVICE_URL || 'http://localhost:4003'
  ),
  searchServiceUrl: normalizeUrl(
    process.env.SEARCH_SERVICE_URL || 'http://localhost:4004'
  ),
  proxyTimeoutMs: positiveInteger(process.env.PROXY_TIMEOUT_MS, 30000)
};
