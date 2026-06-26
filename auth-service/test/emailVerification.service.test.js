const assert = require('node:assert/strict');
const test = require('node:test');

const {
  createEmailVerificationService,
  GENERIC_MESSAGE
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
    failedAttempts: 0,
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
    async recordFailedAttempt(id, maxAttempts) {
      assert.equal(id, state.latest.id);
      state.latest.otp_attempts += 1;
      state.failedAttempts += 1;
      if (state.latest.otp_attempts >= maxAttempts) {
        state.latest.invalidated_at = new Date();
      }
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
      markEmailVerified: async (userId) => {
        assert.equal(userId, user.id);
        state.markedUser = userId;
        return { ...user, status: 'ACTIVE', email_verified_at: new Date() };
      }
    },
    emailVerificationRepository: repository,
    mailService: {
      isConfigured: () => true,
      sendEmailVerificationOtp: async (message) => state.sent.push(message)
    },
    settings: () => ({
      pepper: 'email-pepper',
      otpTtlSeconds: 600,
      resendCooldownSeconds: 60,
      maxAttempts: 5
    }),
    ...overrides
  });
  return { service, state, user };
}

test('sendVerificationOtp stores only HMAC and sends six digits', async () => {
  const harness = createHarness();
  const result = await harness.service.sendVerificationOtp(harness.user, '127.0.0.1');
  assert.deepEqual(result, { message: GENERIC_MESSAGE });
  const otp = harness.state.sent.at(-1).otp;
  assert.match(otp, /^\d{6}$/);
  assert.notEqual(harness.state.latest.otp_hash, otp);
});

test('verifyEmail activates a pending user with a valid OTP', async () => {
  const harness = createHarness();
  await harness.service.sendVerificationOtp(harness.user);
  const otp = harness.state.sent.at(-1).otp;
  const result = await harness.service.verifyEmail({
    email: harness.user.email,
    otp
  });
  assert.equal(result.user.status, 'ACTIVE');
  assert.equal(harness.state.markedUser, harness.user.id);
});

test('wrong email OTP increments attempts', async () => {
  const harness = createHarness();
  await harness.service.sendVerificationOtp(harness.user);
  await assert.rejects(
    harness.service.verifyEmail({ email: harness.user.email, otp: '000000' }),
    (error) => error.code === 'INVALID_EMAIL_OTP'
  );
  assert.equal(harness.state.failedAttempts, 1);
});
