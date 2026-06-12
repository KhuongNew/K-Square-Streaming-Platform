const express = require('express');
const {
  createProxyMiddleware,
  fixRequestBody
} = require('http-proxy-middleware');

const {
  authServiceUrl,
  mediaCoreServiceUrl,
  paymentServiceUrl,
  searchServiceUrl,
  proxyTimeoutMs
} = require('../config/services');

const router = express.Router();

function sendProxyError(res, serviceName) {
  if (res.headersSent) {
    return;
  }

  res.status(503).json({
    error: {
      code: 'SERVICE_UNAVAILABLE',
      message: `${serviceName} is unavailable`
    }
  });
}

function createServiceProxy({ target, serviceName, pathRewrite }) {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    proxyTimeout: proxyTimeoutMs,
    timeout: proxyTimeoutMs,
    pathRewrite,
    on: {
      proxyReq: fixRequestBody,
      error(error, req, res) {
        sendProxyError(res, serviceName);
      }
    }
  });
}

function restoreApiPrefix(prefix, path) {
  if (path === '/') {
    return prefix;
  }
  if (path.startsWith('/?')) {
    return `${prefix}${path.slice(1)}`;
  }
  return `${prefix}${path}`;
}

router.use(
  '/api/auth/health',
  createServiceProxy({
    target: authServiceUrl,
    serviceName: 'auth-service',
    pathRewrite: () => '/health'
  })
);

router.use(
  '/api/media/health',
  createServiceProxy({
    target: mediaCoreServiceUrl,
    serviceName: 'media-core-service',
    pathRewrite: () => '/health'
  })
);

router.use(
  '/api/payment/health',
  createServiceProxy({
    target: paymentServiceUrl,
    serviceName: 'payment-service',
    pathRewrite: () => '/health'
  })
);

router.use(
  '/api/search/health',
  createServiceProxy({
    target: searchServiceUrl,
    serviceName: 'search-service',
    pathRewrite: () => '/health'
  })
);

router.use(
  '/api/auth',
  createServiceProxy({
    target: authServiceUrl,
    serviceName: 'auth-service',
    pathRewrite: (path) => restoreApiPrefix('/api/auth', path)
  })
);

router.use(
  '/api/media',
  createServiceProxy({
    target: mediaCoreServiceUrl,
    serviceName: 'media-core-service',
    pathRewrite: (path) => restoreApiPrefix('/api/media', path)
  })
);

router.use(
  '/api/payment',
  createServiceProxy({
    target: paymentServiceUrl,
    serviceName: 'payment-service',
    pathRewrite: (path) => restoreApiPrefix('/api/payment', path)
  })
);

router.use(
  '/api/search',
  createServiceProxy({
    target: searchServiceUrl,
    serviceName: 'search-service',
    pathRewrite: (path) => restoreApiPrefix('/api/search', path)
  })
);

module.exports = router;
