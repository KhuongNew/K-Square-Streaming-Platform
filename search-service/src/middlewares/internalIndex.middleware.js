const crypto = require('crypto');

function secretsMatch(received, expected) {
  const receivedBuffer = Buffer.from(String(received || ''));
  const expectedBuffer = Buffer.from(String(expected || ''));
  return receivedBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
}

function requireInternalIndexSecret(req, res, next) {
  const configured = String(process.env.SEARCH_INTERNAL_SECRET || '').trim();
  const provided = String(req.headers['x-search-internal-secret'] || '').trim();
  if (!configured || !secretsMatch(provided, configured)) {
    return res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Trusted search indexing context required'
      }
    });
  }
  return next();
}

module.exports = {
  requireInternalIndexSecret
};
