const assert = require('node:assert/strict');
const test = require('node:test');

const {
  GENERIC_MESSAGE,
  createPasswordRecoveryService,
  hashResetToken
} = require('../src/services/passwordRecovery.service');

function createHarness(overrides = {}) {
  const user = {
    id: 7,
    email: 'user@example.com',
    status: 'ACTIVE'
  };
  const state = {
    latest: null,
    sent: [],
    invalidated: [],
    failedAttempts: 0,
    resetCalls: []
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
        otp_verified_at: null,
        reset_token_hash: null,
        reset_token_expires_at: null,
        used_at: null,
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
    async markOtpVerified(value) {
      if (state.latest.otp_verified_at || state.latest.invalidated_at) return false;
      state.latest.otp_verified_at = new Date();
      state.latest.reset_token_hash = value.resetTokenHash;
      state.latest.reset_token_expires_at = value.resetTokenExpiresAt;
      return true;
    },
    async invalidateRequest(id) {
      state.invalidated.push(id);
      if (state.latest?.id === id) state.latest.invalidated_at = new Date();
    },
    async resetPasswordWithToken(value) {
      state.resetCalls.push(value);
      if (
        !state.latest
        || state.latest.used_at
        || state.latest.reset_token_hash !== value.tokenHash
        || new Date(state.latest.reset_token_expires_at) <= new Date()
      ) return false;
      state.latest.used_at = new Date();
      state.refreshTokensRevoked = true;
      state.passwordHash = value.passwordHash;
      return true;
    }
  };
  const mailer = {
    isConfigured: () => true,
    async sendPasswordResetOtp(message) {
      state.sent.push(message);
    }
  };
  const service = createPasswordRecoveryService({
    userRepository: {
      findByEmail: async (email) => email === user.email ? user : null
    },
    passwordRecoveryRepository: repository,
    mailService: mailer,
    hashPassword: async (password) => `bcrypt:${password}`,
    config: {
      pepper: 'unit-test-pepper',
      otpTtlSeconds: 600,
      tokenTtlSeconds: 600,
      resendCooldownSeconds: 60,
      maxAttempts: 5
    },
    ...overrides
  });
  return { service, state, user, repository, mailer };
}

async function requestOtp(harness) {
  const response = await harness.service.forgotPassword({
    email: harness.user.email
  }, '127.0.0.1');
  return {
    response,
    otp: harness.state.sent.at(-1)?.otp
  };
}

test('forgot-password is generic and unknown email does not send mail', async () => {
  const harness = createHarness();
  const result = await harness.service.forgotPassword({
    email: 'missing@example.com'
  }, '127.0.0.1');
  assert.deepEqual(result, { message: GENERIC_MESSAGE });
  assert.equal(harness.state.sent.length, 0);
});

test('existing user stores only an OTP HMAC and sends six digits', async () => {
  const harness = createHarness();
  const { response, otp } = await requestOtp(harness);
  assert.deepEqual(response, { message: GENERIC_MESSAGE });
  assert.match(otp, /^\d{6}$/);
  assert.notEqual(harness.state.latest.otp_hash, otp);
  assert.equal(JSON.stringify(harness.state.latest).includes(otp), false);
});

test('wrong OTP increments attempts and locks after the maximum', async () => {
  const harness = createHarness();
  await requestOtp(harness);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await assert.rejects(
      harness.service.verifyResetOtp({
        email: harness.user.email,
        otp: '999999'
      }),
      (error) => error.code === 'INVALID_RESET_OTP'
    );
  }
  assert.equal(harness.state.failedAttempts, 5);
  assert.ok(harness.state.latest.invalidated_at);
});

test('expired OTP is rejected without issuing a token', async () => {
  const harness = createHarness();
  const { otp } = await requestOtp(harness);
  harness.state.latest.otp_expires_at = new Date(Date.now() - 1000);
  await assert.rejects(
    harness.service.verifyResetOtp({ email: harness.user.email, otp }),
    (error) => error.code === 'INVALID_RESET_OTP'
  );
  assert.equal(harness.state.latest.reset_token_hash, null);
});

test('valid OTP returns an opaque token and stores only its hash', async () => {
  const harness = createHarness();
  const { otp } = await requestOtp(harness);
  const result = await harness.service.verifyResetOtp({
    email: harness.user.email,
    otp
  });
  assert.ok(result.resetToken.length >= 64);
  assert.equal(result.expiresIn, 600);
  assert.equal(
    harness.state.latest.reset_token_hash,
    hashResetToken(result.resetToken)
  );
  assert.notEqual(harness.state.latest.reset_token_hash, result.resetToken);
});

test('OTP cannot be verified twice', async () => {
  const harness = createHarness();
  const { otp } = await requestOtp(harness);
  await harness.service.verifyResetOtp({ email: harness.user.email, otp });
  await assert.rejects(
    harness.service.verifyResetOtp({ email: harness.user.email, otp }),
    (error) => error.code === 'INVALID_RESET_OTP'
  );
});

test('reset updates the password contract, revokes sessions, and cannot replay', async () => {
  const harness = createHarness();
  const { otp } = await requestOtp(harness);
  const { resetToken } = await harness.service.verifyResetOtp({
    email: harness.user.email,
    otp
  });
  const result = await harness.service.resetPassword({
    resetToken,
    newPassword: 'NewPassword123!'
  });
  assert.equal(result.message, 'Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại.');
  assert.equal(harness.state.passwordHash, 'bcrypt:NewPassword123!');
  assert.equal(harness.state.refreshTokensRevoked, true);
  assert.equal(harness.state.resetCalls[0].tokenHash, hashResetToken(resetToken));

  await assert.rejects(
    harness.service.resetPassword({
      resetToken,
      newPassword: 'AnotherPassword123!'
    }),
    (error) => error.code === 'INVALID_RESET_TOKEN'
  );
});

test('invalid reset token is rejected', async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.resetPassword({
      resetToken: 'a'.repeat(64),
      newPassword: 'NewPassword123!'
    }),
    (error) => error.code === 'INVALID_RESET_TOKEN'
  );
});

test('expired reset token is rejected', async () => {
  const harness = createHarness();
  const { otp } = await requestOtp(harness);
  const { resetToken } = await harness.service.verifyResetOtp({
    email: harness.user.email,
    otp
  });
  harness.state.latest.reset_token_expires_at = new Date(Date.now() - 1000);
  await assert.rejects(
    harness.service.resetPassword({
      resetToken,
      newPassword: 'NewPassword123!'
    }),
    (error) => error.code === 'INVALID_RESET_TOKEN'
  );
});

test('resend cooldown avoids creating or sending another OTP', async () => {
  const harness = createHarness();
  await requestOtp(harness);
  const firstHash = harness.state.latest.otp_hash;
  await harness.service.forgotPassword({ email: harness.user.email }, '127.0.0.1');
  assert.equal(harness.state.sent.length, 1);
  assert.equal(harness.state.latest.otp_hash, firstHash);
});

test('SMTP transport errors preserve the generic response and invalidate the OTP', async () => {
  const harness = createHarness({
    mailService: {
      isConfigured: () => true,
      async sendPasswordResetOtp() {
        throw new Error('smtp failed');
      }
    }
  });
  const result = await harness.service.forgotPassword({
    email: harness.user.email
  }, '127.0.0.1');
  assert.deepEqual(result, { message: GENERIC_MESSAGE });
  assert.deepEqual(harness.state.invalidated, [1]);
});

test('unconfigured SMTP fails identically before account lookup', async () => {
  let lookupCount = 0;
  const harness = createHarness({
    userRepository: {
      async findByEmail() {
        lookupCount += 1;
        return null;
      }
    },
    mailService: {
      isConfigured: () => false
    }
  });
  await assert.rejects(
    harness.service.forgotPassword({ email: 'missing@example.com' }),
    (error) => error.code === 'PASSWORD_RECOVERY_UNAVAILABLE'
  );
  assert.equal(lookupCount, 0);
});
