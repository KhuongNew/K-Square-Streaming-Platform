require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const healthRoutes = require('./routes/health.routes');
const proxyRoutes = require('./routes/proxy.routes');
const requestLogger = require('./middlewares/requestLogger.middleware');
const {
  generalApiRateLimiter,
  authRateLimiter,
  passwordRecoveryRateLimiter
} = require('./middlewares/rateLimit.middleware');
const { enforceBodySize } = require('./middlewares/bodyLimit.middleware');
const { errorHandler, notFoundHandler } = require('./middlewares/error.middleware');

const app = express();

const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
if (Number.isSafeInteger(trustProxyHops) && trustProxyHops > 0) {
  app.set('trust proxy', trustProxyHops);
}

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'", 'https:', 'data:'],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'http://localhost:4000', 'http://localhost:4002', 'http://localhost:5173'],
      mediaSrc: ["'self'", 'data:', 'blob:', 'http://localhost:4000', 'http://localhost:4002', 'http://localhost:5173'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", 'https:', "'unsafe-inline'"]
    }
  }
}));

const allowedOrigins = new Set(
  [
    ...(process.env.CORS_ORIGIN || '').split(','),
    ...(process.env.FRONTEND_ORIGIN || '').split(',')
  ]
    .map((value) => value.trim())
    .filter(Boolean)
);
if (allowedOrigins.size === 0) {
  allowedOrigins.add('http://localhost:5173');
}

app.use(cors({
  origin(requestOrigin, callback) {
    if (!requestOrigin || allowedOrigins.has(requestOrigin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));
app.use(requestLogger());
app.use(enforceBodySize);

app.post('/api/auth/login', authRateLimiter);
app.post('/api/auth/register', authRateLimiter);
app.post('/api/auth/verify-email', authRateLimiter);
app.post('/api/auth/resend-verification', authRateLimiter);
app.post('/api/auth/refresh', authRateLimiter);
app.post('/api/auth/forgot-password', passwordRecoveryRateLimiter);
app.post('/api/auth/verify-reset-otp', passwordRecoveryRateLimiter);
app.post('/api/auth/reset-password', passwordRecoveryRateLimiter);
app.use('/api', generalApiRateLimiter);

app.use(healthRoutes);
app.use(proxyRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
