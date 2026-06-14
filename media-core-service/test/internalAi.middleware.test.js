const test = require('node:test');
const assert = require('node:assert/strict');

const { requireAiMediaSecret } = require('../src/middlewares/internalAi.middleware');

function responseRecorder() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test('internal AI source middleware rejects missing secret', () => {
  process.env.AI_MEDIA_INTERNAL_SECRET = 'expected';
  const res = responseRecorder();
  let nextCalled = false;

  requireAiMediaSecret({ get: () => null }, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error.code, 'UNAUTHORIZED');
  assert.equal(nextCalled, false);
});

test('internal AI source middleware accepts matching secret', () => {
  process.env.AI_MEDIA_INTERNAL_SECRET = 'expected';
  let nextCalled = false;

  requireAiMediaSecret({ get: () => 'expected' }, responseRecorder(), () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
});
