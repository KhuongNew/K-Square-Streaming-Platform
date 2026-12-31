const assert = require('node:assert/strict');
const test = require('node:test');

const router = require('../src/routes/proxy.routes');
const {
  enforceBodySize
} = require('../src/middlewares/bodyLimit.middleware');
const {
  isStrictAuthRoute
} = require('../src/middlewares/rateLimit.middleware');

test('gateway strips spoofed user context before route authentication', () => {
  const request = {
    headers: {
      'x-user-id': '999',
      'x-user-email': 'spoof@example.test',
      'x-user-roles': 'ADMIN',
      'x-gateway-auth': 'true',
      'x-auth-context-secret': 'spoofed',
      'x-search-internal-secret': 'spoofed-search-secret'
    }
  };
  let continued = false;

  router.stack[0].handle(request, {}, () => {
    continued = true;
  });

  assert.equal(continued, true);
  assert.equal(request.headers['x-user-id'], undefined);
  assert.equal(request.headers['x-user-roles'], undefined);
  assert.equal(request.headers['x-gateway-auth'], undefined);
  assert.equal(request.headers['x-auth-context-secret'], undefined);
  assert.equal(request.headers['x-search-internal-secret'], undefined);
});

test('AI artifact route is registered as a protected GET route', () => {
  for (const path of [
    '/api/media/:id/ai-jobs/:jobId/outputs/:format',
    '/api/media/:id/ai-jobs/:jobId/lyrics-preview'
  ]) {
    const layer = router.stack.find(
      (candidate) => candidate.route?.path === path
    );

    assert.ok(layer);
    assert.equal(layer.route.methods.get, true);
    assert.equal(layer.route.stack.length, 2);
  }
});

test('profile and avatar routes require authentication before auth proxying', () => {
  for (const [method,path] of [
    ['get','/api/auth/profile'],['patch','/api/auth/profile'],
    ['post','/api/auth/profile/avatar'],['get','/api/auth/profile/avatar'],
    ['delete','/api/auth/profile/avatar']
  ]) {
    const layer=router.stack.find((candidate)=>candidate.route?.path===path&&candidate.route.methods[method]);
    assert.ok(layer);
    assert.equal(layer.route.stack.length,1);
  }
});

test('recommendations uses optional authentication while interactions and feedback require authentication', () => {
  const recLayer = router.stack.find(
    (candidate) => candidate.route?.path === '/api/media/recommendations'
      && candidate.route.methods.get
  );
  assert.ok(recLayer);
  assert.equal(recLayer.route.stack.length, 1);

  let recContinued = false;
  recLayer.route.stack[0].handle({ headers: {} }, {}, () => {
    recContinued = true;
  });
  assert.equal(recContinued, true);

  for (const [method, path] of [
    ['post', '/api/media/:id/interactions'],
    ['post', '/api/media/:id/recommendation-feedback']
  ]) {
    const layer = router.stack.find((candidate) => candidate.route?.path === path);
    assert.ok(layer);
    assert.equal(layer.route.methods[method], true);
    assert.equal(layer.route.stack.length, 1);

    let statusCode;
    let body;
    layer.route.stack[0].handle(
      { headers: {} },
      {
        status(value) {
          statusCode = value;
          return this;
        },
        json(value) {
          body = value;
          return this;
        }
      },
      () => assert.fail('unauthenticated request should not continue')
    );
    assert.equal(statusCode, 401);
    assert.equal(body.error.code, 'UNAUTHORIZED');
  }
});

test('user library write and personal read routes require authentication', () => {
  for (const [method, path] of [
    ['get', '/api/media/favorites/ids'],
    ['get', '/api/media/favorites'],
    ['post', '/api/media/:mediaId/favorite'],
    ['delete', '/api/media/:mediaId/favorite'],
    ['post', '/api/media/playlists'],
    ['get', '/api/media/playlists/me'],
    ['patch', '/api/media/playlists/:playlistId'],
    ['delete', '/api/media/playlists/:playlistId'],
    ['post', '/api/media/playlists/:playlistId/items'],
    ['delete', '/api/media/playlists/:playlistId/items/:mediaId'],
    ['patch', '/api/media/playlists/:playlistId/items/reorder']
  ]) {
    const layer = router.stack.find(
      (candidate) => candidate.route?.path === path
        && candidate.route.methods[method]
    );
    assert.ok(layer, `${method.toUpperCase()} ${path} should be registered`);
    assert.equal(layer.route.methods[method], true);
    assert.equal(layer.route.stack.length, 1);
  }
});

test('playlist detail uses optional authentication for public playlist reads', () => {
  const layer = router.stack.find(
    (candidate) => candidate.route?.path === '/api/media/playlists/:playlistId'
      && candidate.route.methods.get
  );
  assert.ok(layer);
  assert.equal(layer.route.stack.length, 1);
});

test('public search paths remain covered by the search-service proxy', () => {
  const proxyLayer = router.stack.find(
    (candidate) => !candidate.route
      && String(candidate.regexp).includes('\\/api\\/search\\/?')
      && !String(candidate.regexp).includes('health')
  );

  assert.ok(proxyLayer);
  assert.equal(proxyLayer.regexp.test('/api/search'), true);
  assert.equal(proxyLayer.regexp.test('/api/search/suggestions'), true);
});

test('popular and trending media paths remain public through the media proxy', () => {
  const proxyLayer = router.stack.find(
    (candidate) => !candidate.route
      && String(candidate.regexp).includes('\\/api\\/media\\/?')
      && !String(candidate.regexp).includes('health')
  );
  assert.ok(proxyLayer);
  assert.equal(proxyLayer.regexp.test('/api/media/popular'), true);
  assert.equal(proxyLayer.regexp.test('/api/media/trending'), true);
});

test('search popularity batch route requires ADMIN protection', () => {
  const layer = router.stack.find(
    (candidate) => candidate.route?.path === '/api/search/index/media/popularity'
  );
  assert.ok(layer);
  assert.equal(layer.route.methods.post, true);
  assert.equal(layer.route.stack.length, 2);
});

test('catalog search synchronization routes require ADMIN protection', () => {
  for (const [method, path] of [
    ['post', '/api/search/index/catalog'],
    ['post', '/api/search/index/catalog/prune'],
    ['delete', '/api/search/index/catalog/:type/:id']
  ]) {
    const layer = router.stack.find(
      (candidate) => candidate.route?.path === path && candidate.route.methods[method]
    );
    assert.ok(layer);
    assert.equal(layer.route.stack.length, 2);
  }
});

test('artist and album catalog admin routes require ADMIN protection', () => {
  for (const [method, path] of [
      ['post', '/api/media/admin/artists'],
      ['patch', '/api/media/admin/artists/:artistId'],
      ['delete', '/api/media/admin/artists/:artistId'],
      ['post', '/api/media/admin/artists/:artistId/avatar'],
      ['delete', '/api/media/admin/artists/:artistId/avatar'],
      ['post', '/api/media/admin/artists/:artistId/cover'],
      ['delete', '/api/media/admin/artists/:artistId/cover'],
      ['post', '/api/media/admin/albums'],
      ['patch', '/api/media/admin/albums/:albumId'],
      ['delete', '/api/media/admin/albums/:albumId'],
      ['post', '/api/media/admin/albums/:albumId/cover'],
      ['delete', '/api/media/admin/albums/:albumId/cover'],
    ['put', '/api/media/admin/items/:mediaId/artists'],
    ['post', '/api/media/admin/albums/:albumId/tracks'],
    ['delete', '/api/media/admin/albums/:albumId/tracks/:mediaId'],
    ['patch', '/api/media/admin/albums/:albumId/tracks/reorder']
    ,['post', '/api/media/admin/catalog/reindex']
  ]) {
    const layer = router.stack.find(
      (candidate) => candidate.route?.path === path && candidate.route.methods[method]
    );
    assert.ok(layer, `${method.toUpperCase()} ${path} should be registered`);
    assert.equal(layer.route.stack.length, 2);
  }
});

test('timed lyrics review routes require ADMIN protection', () => {
  for (const [method, path] of [
    ['get', '/api/media/admin/:mediaId/lyrics/versions'],
    ['post', '/api/media/admin/:mediaId/lyrics/versions'],
    ['get', '/api/media/admin/:mediaId/lyrics/versions/:versionId'],
    ['put', '/api/media/admin/:mediaId/lyrics/versions/:versionId'],
    ['post', '/api/media/admin/:mediaId/lyrics/versions/:versionId/approve'],
    ['post', '/api/media/admin/:mediaId/lyrics/versions/:versionId/reject'],
    ['post', '/api/media/admin/:mediaId/lyrics/versions/:versionId/publish'],
    ['post', '/api/media/admin/:mediaId/lyrics/versions/:versionId/unpublish'],
    ['post', '/api/media/admin/:mediaId/lyrics/versions/:versionId/clone-draft']
  ]) {
    const layer = router.stack.find(
      (candidate) => candidate.route?.path === path && candidate.route.methods[method]
    );
    assert.ok(layer, `${method.toUpperCase()} ${path} should be registered`);
    assert.equal(layer.route.stack.length, 2);
  }
});

test('file list and download routes apply optional authentication', () => {
  for (const path of [
      '/api/media/:mediaId/lyrics/timed',
      '/api/media/artists/:artistId/avatar',
      '/api/media/artists/:artistId/cover',
      '/api/media/albums/:albumId/cover',
      '/api/media/:id/files',
    '/api/media/files/:fileId/download'
  ]) {
    const layer = router.stack.find(
      (candidate) => candidate.route?.path === path && candidate.route.methods.get
    );
    assert.ok(layer);
    assert.equal(layer.route.methods.get, true);
    assert.equal(layer.route.stack.length, 1);
  }
});

test('password recovery routes use the public auth proxy and strict limiter', () => {
  const proxyLayer = router.stack.find(
    (candidate) => !candidate.route
      && String(candidate.regexp).includes('\\/api\\/auth\\/?')
      && !String(candidate.regexp).includes('health')
  );
  assert.ok(proxyLayer);
  for (const path of [
    '/api/auth/forgot-password',
    '/api/auth/verify-reset-otp',
    '/api/auth/reset-password'
  ]) {
    assert.equal(proxyLayer.regexp.test(path), true);
    assert.equal(isStrictAuthRoute({ originalUrl: path }), true);
  }
});

test('AI remote-session management routes require ADMIN protection', () => {
  for (const [method, path] of [
    ['get', '/api/media/admin/ai/remote-session'],
    ['put', '/api/media/admin/ai/remote-session'],
    ['post', '/api/media/admin/ai/remote-session/test'],
    ['delete', '/api/media/admin/ai/remote-session']
  ]) {
    const layer = router.stack.find(
      (candidate) => candidate.route?.path === path && candidate.route.methods[method]
    );
    assert.ok(layer, `${method.toUpperCase()} ${path} should be registered`);
    assert.equal(layer.route.stack.length, 2);
  }
});

test('/api/admin guard blocks unauthenticated (401) and non-ADMIN (403) callers for Smart Mood routes', () => {
  const jwt = require('jsonwebtoken');
  const originalSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = 'test-gateway-secret';
  const adminMountIndex = router.stack.findIndex(
    (layer) => !layer.route
      && String(layer.regexp).includes('\\/api\\/admin')
  );
  assert.ok(adminMountIndex >= 0);

  const authGuard = router.stack[adminMountIndex].handle;
  const roleGuard = router.stack[adminMountIndex + 1].handle;
  assert.equal(typeof authGuard, 'function');
  assert.equal(typeof roleGuard, 'function');

  function makeRes() {
    return {
      statusCode: 200,
      body: null,
      status(value) {
        this.statusCode = value;
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      }
    };
  }

  try {
    for (const targetUrl of [
      '/api/admin/ai-models',
      '/api/admin/ai-models/upload',
      '/api/admin/ai-models/1/activate',
      '/api/admin/ai-models/segment-stats',
      '/api/admin/ai-models/feedback-export?format=csv',
      '/api/admin/ai-models/maintenance',
      '/api/admin/media/1/analyze-mood'
    ]) {
      const unauthRes = makeRes();
      authGuard({ headers: {}, originalUrl: targetUrl }, unauthRes, () => {
        assert.fail(`unauthenticated request to ${targetUrl} should be rejected`);
      });
      assert.equal(unauthRes.statusCode, 401);
      assert.equal(unauthRes.body.error.code, 'UNAUTHORIZED');

      const userToken = jwt.sign({ sub: 9, email: 'user@test.local', roles: ['USER'] }, process.env.JWT_ACCESS_SECRET);
      const userReq = { headers: { authorization: `Bearer ${userToken}` }, originalUrl: targetUrl };
      const userRes = makeRes();
      let passedAuth = false;
      authGuard(userReq, userRes, () => { passedAuth = true; });
      assert.equal(passedAuth, true);
      roleGuard(userReq, userRes, () => {
        assert.fail(`non-ADMIN request to ${targetUrl} should be rejected`);
      });
      assert.equal(userRes.statusCode, 403);
      assert.equal(userRes.body.error.code, 'FORBIDDEN');
    }
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = originalSecret;
  }
});

test('enforceBodySize allows 25 MB multipart .sav uploads and rejects > 1 MB JSON', () => {
  let multipartAllowed = false;
  enforceBodySize(
    {
      headers: {
        'content-type': 'multipart/form-data; boundary=----ksquare',
        'content-length': String(25 * 1024 * 1024)
      }
    },
    {},
    () => { multipartAllowed = true; }
  );
  assert.equal(multipartAllowed, true);

  let statusCode;
  let body;
  enforceBodySize(
    {
      headers: {
        'content-type': 'application/json',
        'content-length': String((1024 * 1024) + 1)
      }
    },
    {
      status(value) {
        statusCode = value;
        return this;
      },
      json(value) {
        body = value;
        return this;
      }
    },
    () => assert.fail('oversized JSON body should be rejected')
  );
  assert.equal(statusCode, 413);
  assert.equal(body.error.code, 'REQUEST_TOO_LARGE');
});
