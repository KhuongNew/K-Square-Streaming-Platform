const crypto = require('crypto');

function secretsMatch(received, expected) {
  const receivedBuffer = Buffer.from(String(received || ''));
  const expectedBuffer = Buffer.from(String(expected || ''));
  return receivedBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
}

function requireGatewayUser(req, res, next) {
  const expectedSecret = process.env.AUTH_CONTEXT_HEADER_SECRET
    || 'dev_gateway_internal_secret';
  const userId = Number(req.headers['x-user-id']);
  const gatewayAuthenticated = req.headers['x-gateway-auth'] === 'true';
  const trustedGateway = secretsMatch(
    req.headers['x-auth-context-secret'],
    expectedSecret
  );

  if (
    !gatewayAuthenticated
    || !trustedGateway
    || !Number.isSafeInteger(userId)
    || userId <= 0
  ) {
    return res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required'
      }
    });
  }

  req.user = {
    id: userId,
    email: String(req.headers['x-user-email'] || ''),
    roles: String(req.headers['x-user-roles'] || '')
      .split(',')
      .map((role) => role.trim())
      .filter(Boolean)
  };
  return next();
}

function allowDevUserLookup(req, res, next) {
  if (
    String(process.env.ALLOW_DEV_USER_ID_LOOKUP || '').toLowerCase() === 'true'
    && process.env.NODE_ENV !== 'production'
  ) {
    return next();
  }

  return res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found'
    }
  });
}

module.exports = {
  requireGatewayUser,
  allowDevUserLookup
};
