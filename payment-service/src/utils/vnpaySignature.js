const crypto = require('crypto');

function normalizeParams(params) {
  return Object.entries(params || {})
    .filter(([key, value]) => (
      key !== 'vnp_SecureHash'
      && key !== 'vnp_SecureHashType'
      && value !== undefined
      && value !== null
      && value !== ''
    ))
    .map(([key, value]) => [
      key,
      Array.isArray(value) ? String(value[0] || '') : String(value)
    ])
    .filter(([, value]) => value !== '')
    .sort(([left], [right]) => {
      if (left < right) {
        return -1;
      }
      return left > right ? 1 : 0;
    });
}

function toQueryString(params) {
  return normalizeParams(params)
    .map(([key, value]) => (
      `${encodeURIComponent(key)}=${encodeURIComponent(value).replace(/%20/g, '+')}`
    ))
    .join('&');
}

function signParams(params, secret) {
  return crypto
    .createHmac('sha512', secret)
    .update(toQueryString(params), 'utf8')
    .digest('hex');
}

function verifySignature(params, secret) {
  const provided = String(params?.vnp_SecureHash || '').toLowerCase();
  if (!provided || !/^[a-f0-9]{128}$/.test(provided)) {
    return false;
  }

  const expected = signParams(params, secret).toLowerCase();
  return crypto.timingSafeEqual(
    Buffer.from(provided, 'hex'),
    Buffer.from(expected, 'hex')
  );
}

function buildSignedUrl(baseUrl, params, secret) {
  const query = toQueryString(params);
  const signature = signParams(params, secret);
  return `${baseUrl}?${query}&vnp_SecureHash=${signature}`;
}

module.exports = {
  normalizeParams,
  toQueryString,
  signParams,
  verifySignature,
  buildSignedUrl
};
