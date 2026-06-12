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

function unauthorized(res) {
  return res.status(401).json({
    error: {
      code: 'UNAUTHORIZED',
      message: 'Authentication required'
    }
  });
}

function authenticate(req, res, next) {
  const [scheme, token] = String(req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return unauthorized(res);
  }

  try {
    const payload = jwt.verify(token, getAccessTokenSecret());
    const userId = Number(payload.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      return unauthorized(res);
    }

    req.user = {
      id: userId,
      email: typeof payload.email === 'string' ? payload.email : '',
      roles: Array.isArray(payload.roles) ? payload.roles.map(String) : []
    };
    return next();
  } catch (error) {
    return unauthorized(res);
  }
}

module.exports = {
  authenticate
};
