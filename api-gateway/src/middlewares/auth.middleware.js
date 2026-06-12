const jwt = require('jsonwebtoken');

function getAccessTokenSecret() {
  const secret = process.env.JWT_ACCESS_SECRET
    || process.env.JWT_SECRET
    || 'change-me';

  if (process.env.NODE_ENV === 'production' && secret === 'change-me') {
    throw new Error('JWT_ACCESS_SECRET must be configured in production');
  }
  return secret;
}

function unauthorized(res, code = 'UNAUTHORIZED', message = 'Authentication required') {
  return res.status(401).json({
    error: {
      code,
      message
    }
  });
}

function requireAuth(req, res, next) {
  const [scheme, token] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return unauthorized(res);
  }

  try {
    const payload = jwt.verify(token, getAccessTokenSecret());
    const userId = Number(payload.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      return unauthorized(res, 'INVALID_TOKEN', 'Invalid or expired access token');
    }

    req.user = {
      id: userId,
      email: typeof payload.email === 'string' ? payload.email : '',
      roles: Array.isArray(payload.roles)
        ? payload.roles.map((role) => String(role).toUpperCase())
        : []
    };
    return next();
  } catch (error) {
    return unauthorized(res, 'INVALID_TOKEN', 'Invalid or expired access token');
  }
}

function requireRole(requiredRole) {
  const normalizedRole = String(requiredRole).toUpperCase();

  return function roleGuard(req, res, next) {
    if (!req.user) {
      return unauthorized(res);
    }

    if (!req.user.roles.includes(normalizedRole)) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `${normalizedRole} role required`
        }
      });
    }

    return next();
  };
}

function optionalAuth(req, res, next) {
  if (!req.headers.authorization) {
    return next();
  }
  return requireAuth(req, res, next);
}

module.exports = {
  requireAuth,
  requireRole,
  optionalAuth,
  authenticate: requireAuth
};
