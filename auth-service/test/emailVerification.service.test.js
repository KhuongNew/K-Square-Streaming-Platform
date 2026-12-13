const assert = require('node:assert/strict');
const test = require('node:test');

const {
  createEmailVerificationService,
  GENERIC_MESSAGE,
  hashVerificationToken
} = require('../src/services/emailVerification.service');

function createHarness(overrides = {}) {
  const user = {
    id: 9,
    email: 'new@example.test',
    status: 'PENDING_EMAIL'
  };
  const state = {
    latest: null,
    sent: [],
    markedUser: null
  };
  let nextId = 1;
  const repository = {
    async invalidateActiveRequests() {
      if (state.latest) state.latest.invalidated_at = new Date();
    },
    async createRequest(value) {
      state.latest = {
        id: nextId++,
        user_id: value.userId,
        otp_hash: value.otpHash,
        otp_expires_at: value.otpExpiresAt,
        otp_attempts: 0,
        verified_at: null,
        invalidated_at: null,
        created_at: new Date()
      };
      return state.latest.id;
    },
    async findLatestRequestByUserId() {
      return state.latest;
    },
    async findByTokenHash(tokenHash) {
      return state.latest?.otp_hash === tokenHash ? state.latest : null;
    },
    async markVerified(id) {
      if (state.latest.id !== id || state.latest.invalidated_at || state.latest.verified_at) return false;
      state.latest.verified_at = new Date();
      return true;
    },
    async invalidateRequest(id) {
      if (state.latest?.id === id) state.latest.invalidated_at = new Date();
    }
  };
  const service = createEmailVerificationService({
    userRepository: {
      findByEmail: async (email) => email === user.email ? user : null,
      findById: async (userId) => userId === user.id ? user : null,
      markEmailVerified: async (userId) => {
        assert.equal(userId, user.id);
        state.markedUser = userId;
        return { ...user, status: 'ACTIVE', email_verified_at: new Date() };
      }
    },
    emailVerificationRepository: repository,
    mailService: {
      isConfigured: () => true,
      sendEmailVerificationLink: async (message) => state.sent.push(message)
    },
    settings: () => ({
      pepper: 'email-pepper',
      tokenTtlSeconds: 600,
      resendCooldownSeconds: 60,
      maxAttempts: 5,
      frontendBaseUrl: 'https://k-square.test'
    }),
    ...overrides
  });
  return { service, state, user };
}

function tokenFromLatestEmail(harness) {
  const url = harness.state.sent.at(-1).verificationUrl;
  return new URL(url).searchParams.get('token');
}

test('sendVerificationEmail stores only token HMAC and sends a frontend link', async () => {
  const harness = createHarness();
  const result = await harness.service.sendVerificationEmail(harness.user, '127.0.0.1');
  assert.deepEqual(result, { message: GENERIC_MESSAGE });
  const token = tokenFromLatestEmail(harness);
  assert.ok(token.length >= 32);
  assert.equal(harness.state.latest.otp_hash, hashVerificationToken(token, 'email-pepper'));
  assert.match(harness.state.sent.at(-1).verificationUrl, /^https:\/\/k-square\.test\/verify-email\?token=/);
});

test('verifyEmail activates a pending user with a valid token', async () => {
  const harness = createHarness();
  await harness.service.sendVerificationEmail(harness.user);
  const token = tokenFromLatestEmail(harness);
  const result = await harness.service.verifyEmail({ token });
  assert.equal(result.user.status, 'ACTIVE');
  assert.equal(harness.state.markedUser, harness.user.id);
});

test('wrong email verification token is rejected', async () => {
  const harness = createHarness();
  await harness.service.sendVerificationEmail(harness.user);
  await assert.rejects(
    harness.service.verifyEmail({ token: 'x'.repeat(64) }),
    (error) => error.code === 'INVALID_EMAIL_VERIFICATION_LINK'
  );
});
