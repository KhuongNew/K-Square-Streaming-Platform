const assert = require('node:assert/strict');
const test = require('node:test');

const {
  resetPasswordWithTokenUsingPool
} = require('../src/repositories/passwordRecovery.repository');

test('password reset transaction updates hash, revokes refresh tokens, and consumes request', async () => {
  const statements = [];
  const connection = {
    async beginTransaction() {
      statements.push('BEGIN');
    },
    async execute(sql, params) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT id, user_id')) {
        return [[{
          id: 12,
          user_id: 7,
          reset_token_expires_at: new Date(Date.now() + 60_000),
          used_at: null,
          invalidated_at: null
        }]];
      }
      return [{ affectedRows: 1 }];
    },
    async commit() {
      statements.push('COMMIT');
    },
    async rollback() {
      statements.push('ROLLBACK');
    },
    release() {
      statements.push('RELEASE');
    }
  };
  const result = await resetPasswordWithTokenUsingPool(
    { getConnection: async () => connection },
    { tokenHash: 'token-hash', passwordHash: 'bcrypt-hash' }
  );
  assert.equal(result, true);
  assert.ok(statements.some(
    (entry) => entry.sql?.startsWith('UPDATE users SET password_hash')
  ));
  assert.ok(statements.some(
    (entry) => entry.sql?.startsWith('UPDATE refresh_tokens SET revoked_at')
  ));
  assert.ok(statements.some(
    (entry) => entry.sql?.includes('SET used_at = CURRENT_TIMESTAMP')
  ));
  assert.equal(statements.includes('COMMIT'), true);
  assert.equal(statements.includes('ROLLBACK'), false);
  assert.equal(statements.at(-1), 'RELEASE');
});

test('invalid or expired reset token rolls back without changing credentials', async () => {
  const statements = [];
  const connection = {
    async beginTransaction() {},
    async execute(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      return normalized.startsWith('SELECT id, user_id') ? [[]] : [{ affectedRows: 1 }];
    },
    async commit() {
      assert.fail('invalid token must not commit');
    },
    async rollback() {
      statements.push('ROLLBACK');
    },
    release() {}
  };
  const result = await resetPasswordWithTokenUsingPool(
    { getConnection: async () => connection },
    { tokenHash: 'invalid', passwordHash: 'unused' }
  );
  assert.equal(result, false);
  assert.equal(
    statements.some((sql) => sql.startsWith('UPDATE users')),
    false
  );
  assert.equal(statements.includes('ROLLBACK'), true);
});
