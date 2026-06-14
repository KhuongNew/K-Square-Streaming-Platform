const assert = require('node:assert/strict');
const test = require('node:test');

const router = require('../src/routes/proxy.routes');

test('AI artifact route is registered as a protected GET route', () => {
  const layer = router.stack.find(
    (candidate) => candidate.route?.path
      === '/api/media/:id/ai-jobs/:jobId/outputs/:format'
  );

  assert.ok(layer);
  assert.equal(layer.route.methods.get, true);
  assert.equal(layer.route.stack.length, 2);
});
