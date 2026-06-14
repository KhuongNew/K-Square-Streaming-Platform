const assert = require('node:assert/strict');
const test = require('node:test');

const { requireInternalIndexSecret } = require('../src/middlewares/internalIndex.middleware');

test('requires the configured internal indexing secret', () => {
  const previous = process.env.SEARCH_INTERNAL_SECRET;
  process.env.SEARCH_INTERNAL_SECRET = 'test-search-secret';
  let status;
  let body;
  requireInternalIndexSecret(
    { headers: {} },
    {
      status(value) {
        status = value;
        return this;
      },
      json(value) {
        body = value;
      }
    },
    () => assert.fail('missing secret must not continue')
  );
  assert.equal(status, 401);
  assert.equal(body.error.code, 'UNAUTHORIZED');

  let continued = false;
  requireInternalIndexSecret(
    { headers: { 'x-search-internal-secret': 'test-search-secret' } },
    {},
    () => {
      continued = true;
    }
  );
  assert.equal(continued, true);

  if (previous === undefined) delete process.env.SEARCH_INTERNAL_SECRET;
  else process.env.SEARCH_INTERNAL_SECRET = previous;
});
