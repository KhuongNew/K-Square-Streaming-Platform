const { rateLimit } = require('express-rate-limit');

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function sendRateLimited(req, res) {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.'
    }
  });
}

function isStrictAuthRoute(req) {
  return /^\/api\/auth\/(login|register|verify-email|resend-verification|refresh|forgot-password|verify-reset-otp|reset-password)\/?$/
    .test(req.originalUrl.split('?')[0]);
}

const generalApiRateLimiter = rateLimit({
  windowMs: positiveInteger(process.env.RATE_LIMIT_WINDOW_MS, 60000),
  limit: positiveInteger(process.env.RATE_LIMIT_MAX, 300),
  standardHeaders: true,
  legacyHeaders: false,
  skip: isStrictAuthRoute,
  handler: sendRateLimited
});

const authRateLimiter = rateLimit({
  windowMs: positiveInteger(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 60000),
  limit: positiveInteger(process.env.AUTH_RATE_LIMIT_MAX, 20),
  standardHeaders: true,
  legacyHeaders: false,
  handler: sendRateLimited
});

const passwordRecoveryRateLimiter = rateLimit({
  windowMs: positiveInteger(
    process.env.PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
    60000
  ),
  limit: positiveInteger(process.env.PASSWORD_RESET_RATE_LIMIT_MAX, 10),
  standardHeaders: true,
  legacyHeaders: false,
  handler: sendRateLimited
});

module.exports = {
  generalApiRateLimiter,
  authRateLimiter,
  passwordRecoveryRateLimiter,
  isStrictAuthRoute
};
