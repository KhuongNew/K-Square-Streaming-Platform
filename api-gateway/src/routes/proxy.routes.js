const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

const {
  authServiceUrl,
  mediaCoreServiceUrl,
  paymentServiceUrl,
  searchServiceUrl,
  proxyTimeoutMs
} = require('../config/services');
const {
  requireAuth,
  requireRole,
  optionalAuth
} = require('../middlewares/auth.middleware');

const router = express.Router();

const USER_CONTEXT_HEADERS = [
  'x-user-id',
  'x-user-email',
  'x-user-roles',
  'x-gateway-auth',
  'x-auth-context-secret'
];
const INTERNAL_SEARCH_HEADER = 'x-search-internal-secret';

router.use((req, res, next) => {
  USER_CONTEXT_HEADERS.forEach((header) => delete req.headers[header]);
  delete req.headers[INTERNAL_SEARCH_HEADER];
  next();
});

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
      proxyRes(proxyRes) {
        delete proxyRes.headers['access-control-allow-origin'];
        delete proxyRes.headers['access-control-allow-credentials'];
        delete proxyRes.headers['access-control-allow-methods'];
        delete proxyRes.headers['access-control-allow-headers'];
        delete proxyRes.headers['access-control-expose-headers'];
      },
      proxyReq(proxyReq, req) {
        const trustedHeaders = req.headers['x-gateway-auth'] === 'true'
          ? {
              id: req.headers['x-user-id'],
              email: req.headers['x-user-email'],
              roles: req.headers['x-user-roles'],
              secret: req.headers['x-auth-context-secret']
            }
          : null;
        USER_CONTEXT_HEADERS.forEach((header) => proxyReq.removeHeader(header));

        if (req.user) {
          proxyReq.setHeader('x-user-id', String(req.user.id));
          proxyReq.setHeader('x-user-email', req.user.email);
          proxyReq.setHeader('x-user-roles', req.user.roles.join(','));
          proxyReq.setHeader('x-gateway-auth', 'true');
          proxyReq.setHeader(
            'x-auth-context-secret',
            process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret'
          );
        } else if (trustedHeaders) {
          proxyReq.setHeader('x-user-id', trustedHeaders.id);
          proxyReq.setHeader('x-user-email', trustedHeaders.email);
          proxyReq.setHeader('x-user-roles', trustedHeaders.roles);
          proxyReq.setHeader('x-gateway-auth', 'true');
          proxyReq.setHeader('x-auth-context-secret', trustedHeaders.secret);
        }
      },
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

router.get('/api/auth/profile', requireAuth);
router.patch('/api/auth/profile', requireAuth);
router.post('/api/auth/change-password', requireAuth);
router.post('/api/auth/profile/avatar', requireAuth);
router.get('/api/auth/profile/avatar', requireAuth);
router.delete('/api/auth/profile/avatar', requireAuth);

router.use(
  '/api/auth',
  createServiceProxy({
    target: authServiceUrl,
    serviceName: 'auth-service',
    pathRewrite: (path) => restoreApiPrefix('/api/auth', path)
  })
);

router.post('/api/payment/orders', requireAuth);
router.get('/api/payment/orders/:id', requireAuth);
router.post('/api/payment/orders/:id/mock-success', requireAuth);
router.post('/api/payment/orders/:id/mock-fail', requireAuth);
router.post('/api/payment/orders/:id/vnpay-url', requireAuth);
router.get('/api/payment/users/me/subscription', requireAuth);
router.get('/api/payment/users/me/entitlements', requireAuth);
router.get('/api/payment/users/me/history', requireAuth);

const requireAdmin = [requireAuth, requireRole('ADMIN')];
const mediaCoreProxy = createServiceProxy({
  target: mediaCoreServiceUrl,
  serviceName: 'media-core-service',
  pathRewrite: (path) => restoreApiPrefix('/api/media', path)
});

router.get('/api/media/recommendations', optionalAuth);
router.post('/api/media/:id/interactions', requireAuth);
router.post('/api/media/:id/recommendation-feedback', requireAuth);
router.get('/api/media/favorites/ids', requireAuth);
router.get('/api/media/favorites', requireAuth);
router.get('/api/media/history/recent', requireAuth);
router.post('/api/media/history/recent', requireAuth);
router.get('/api/media/albums/favorites/ids', requireAuth);
router.post('/api/media/albums/:albumId/favorite', requireAuth);
router.delete('/api/media/albums/:albumId/favorite', requireAuth);
router.get('/api/media/artists/follows/ids', requireAuth);
router.get('/api/media/artists/following', requireAuth);
router.post('/api/media/artists/:artistId/follow', requireAuth);
router.delete('/api/media/artists/:artistId/follow', requireAuth);
router.post('/api/media/:mediaId/favorite', requireAuth);
router.delete('/api/media/:mediaId/favorite', requireAuth);
router.post('/api/media/playlists', requireAuth);
router.get('/api/media/playlists/me', requireAuth);
router.get('/api/media/playlists/saved/ids', requireAuth);
router.get('/api/media/playlists/saved', requireAuth);
router.post('/api/media/playlists/:playlistId/save', requireAuth);
router.delete('/api/media/playlists/:playlistId/save', requireAuth);
router.get('/api/media/playlists/:playlistId', optionalAuth);
router.patch('/api/media/playlists/:playlistId', requireAuth);
router.delete('/api/media/playlists/:playlistId', requireAuth);
router.post('/api/media/playlists/:playlistId/items', requireAuth);
router.delete('/api/media/playlists/:playlistId/items/:mediaId', requireAuth);
router.patch('/api/media/playlists/:playlistId/items/reorder', requireAuth);
router.post('/api/media/admin/artists', ...requireAdmin);
router.patch('/api/media/admin/artists/:artistId', ...requireAdmin);
router.delete('/api/media/admin/artists/:artistId', ...requireAdmin);
router.post('/api/media/admin/artists/:artistId/avatar', ...requireAdmin);
router.delete('/api/media/admin/artists/:artistId/avatar', ...requireAdmin);
router.post('/api/media/admin/artists/:artistId/cover', ...requireAdmin);
router.delete('/api/media/admin/artists/:artistId/cover', ...requireAdmin);
router.post('/api/media/admin/albums', ...requireAdmin);
router.patch('/api/media/admin/albums/:albumId', ...requireAdmin);
router.delete('/api/media/admin/albums/:albumId', ...requireAdmin);
router.post('/api/media/admin/albums/:albumId/cover', ...requireAdmin);
router.delete('/api/media/admin/albums/:albumId/cover', ...requireAdmin);
router.put('/api/media/admin/items/:mediaId/artists', ...requireAdmin);
router.post('/api/media/admin/albums/:albumId/tracks', ...requireAdmin);
router.delete('/api/media/admin/albums/:albumId/tracks/:mediaId', ...requireAdmin);
router.patch('/api/media/admin/albums/:albumId/tracks/reorder', ...requireAdmin);
router.post('/api/media/admin/catalog/reindex', ...requireAdmin);
router.get('/api/media/admin/ai/remote-session', ...requireAdmin);
router.put('/api/media/admin/ai/remote-session', ...requireAdmin);
router.post('/api/media/admin/ai/remote-session/test', ...requireAdmin);
router.delete('/api/media/admin/ai/remote-session', ...requireAdmin);
router.get('/api/media/admin/:mediaId/lyrics/versions', ...requireAdmin);
router.post('/api/media/admin/:mediaId/lyrics/versions', ...requireAdmin);
router.get('/api/media/admin/:mediaId/lyrics/versions/:versionId', ...requireAdmin);
router.put('/api/media/admin/:mediaId/lyrics/versions/:versionId', ...requireAdmin);
router.post('/api/media/admin/:mediaId/lyrics/versions/:versionId/approve', ...requireAdmin);
router.post('/api/media/admin/:mediaId/lyrics/versions/:versionId/reject', ...requireAdmin);
router.post('/api/media/admin/:mediaId/lyrics/versions/:versionId/publish', ...requireAdmin);
router.post('/api/media/admin/:mediaId/lyrics/versions/:versionId/unpublish', ...requireAdmin);
router.post('/api/media/admin/:mediaId/lyrics/versions/:versionId/clone-draft', ...requireAdmin);

router.post('/api/media', ...requireAdmin);
router.put('/api/media/:id', ...requireAdmin);
router.delete('/api/media/:id', ...requireAdmin);
router.post('/api/media/:id/files', ...requireAdmin);
router.delete('/api/media/:id/files/:fileId', ...requireAdmin);
router.post('/api/media/:id/lyrics/generate', ...requireAdmin);
router.get('/api/media/:id/ai-jobs', ...requireAdmin);
router.get('/api/media/:id/ai-jobs/:jobId', ...requireAdmin);
router.get('/api/media/:id/ai-jobs/:jobId/sync', ...requireAdmin);
router.get('/api/media/:id/ai-jobs/:jobId/lyrics-preview', ...requireAdmin);
router.get('/api/media/:id/ai-jobs/:jobId/outputs/:format', ...requireAdmin);

router.get('/api/media/:id/playback', optionalAuth);
router.get('/api/media/:id/stream', optionalAuth);
router.get('/api/media/files/:fileId/stream', optionalAuth);
router.get('/api/media/:mediaId/lyrics/timed', optionalAuth);
router.get('/api/media/artists/:artistId/avatar', optionalAuth);
router.get('/api/media/artists/:artistId/cover', optionalAuth);
router.get('/api/media/albums/:albumId/cover', optionalAuth);
router.get('/api/media/:id/files', optionalAuth);
router.get('/api/media/files/:fileId/download', optionalAuth);

router.use('/api/admin', ...requireAdmin);
router.get('/api/search/history', optionalAuth);
router.post('/api/search/history', optionalAuth);
router.delete('/api/search/history', requireAuth);
router.delete('/api/search/history/:id', requireAuth);
router.post('/api/search/index/media', ...requireAdmin);
router.post('/api/search/index/media/popularity', ...requireAdmin);
router.delete('/api/search/index/media/:mediaId', ...requireAdmin);
router.post('/api/search/index/catalog', ...requireAdmin);
router.post('/api/search/index/catalog/prune', ...requireAdmin);
router.delete('/api/search/index/catalog/:type/:id', ...requireAdmin);

router.use('/api/search/index', (req, res, next) => {
  req.headers[INTERNAL_SEARCH_HEADER] = process.env.SEARCH_INTERNAL_SECRET
    || 'dev_search_internal_secret';
  next();
});

router.use((req, res, next) => {
  if (req.user) {
    req.headers['x-user-id'] = String(req.user.id);
    req.headers['x-user-email'] = req.user.email;
    req.headers['x-user-roles'] = req.user.roles.join(',');
    req.headers['x-gateway-auth'] = 'true';
    req.headers['x-auth-context-secret'] = process.env.AUTH_CONTEXT_HEADER_SECRET
      || 'dev_gateway_internal_secret';
  }
  next();
});

router.use(
  '/api/admin',
  createServiceProxy({
    target: mediaCoreServiceUrl,
    serviceName: 'media-core-service',
    pathRewrite: (path) => restoreApiPrefix('/api/admin', path)
  })
);

router.use(
  '/api/media',
  mediaCoreProxy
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
