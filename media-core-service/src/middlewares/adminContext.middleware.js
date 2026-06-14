function requireAdminContext(req, res, next) {
  const expectedSecret = process.env.AUTH_CONTEXT_HEADER_SECRET
    || 'dev_gateway_internal_secret';
  const roles = String(req.headers['x-user-roles'] || '')
    .split(',')
    .map((role) => role.trim().toUpperCase())
    .filter(Boolean);
  const trusted = req.headers['x-gateway-auth'] === 'true'
    && req.headers['x-auth-context-secret'] === expectedSecret;

  if (!trusted || !req.headers['x-user-id']) {
    return res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required'
      }
    });
  }
  if (!roles.includes('ADMIN')) {
    return res.status(403).json({
      error: {
        code: 'FORBIDDEN',
        message: 'ADMIN role required'
      }
    });
  }
  return next();
}

module.exports = {
  requireAdminContext
};
