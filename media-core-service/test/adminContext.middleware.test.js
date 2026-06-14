const assert = require('node:assert/strict');
const test = require('node:test');

const { requireAdminContext } = require('../src/middlewares/adminContext.middleware');

function invoke(headers = {}) {
  let status;
  let body;
  let continued = false;
  requireAdminContext(
    { headers },
    {
      status(value) {
        status = value;
        return this;
      },
      json(value) {
        body = value;
        return this;
      }
    },
    () => {
      continued = true;
    }
  );
  return { status, body, continued };
}

test('rejects missing or spoofed direct-service admin context', () => {
  assert.equal(invoke().status, 401);
  assert.equal(invoke({
    'x-user-id': '1',
    'x-user-roles': 'ADMIN',
    'x-gateway-auth': 'true',
    'x-auth-context-secret': 'wrong'
  }).status, 401);
});

test('rejects trusted USER and accepts trusted ADMIN', () => {
  const context = {
    'x-user-id': '1',
    'x-gateway-auth': 'true',
    'x-auth-context-secret': 'dev_gateway_internal_secret'
  };
  const user = invoke({ ...context, 'x-user-roles': 'USER' });
  assert.equal(user.status, 403);
  assert.equal(user.body.error.code, 'FORBIDDEN');
  assert.equal(invoke({ ...context, 'x-user-roles': 'USER,ADMIN' }).continued, true);
});
