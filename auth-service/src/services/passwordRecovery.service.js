const crypto = require('crypto');

const userRepository = require('../repositories/user.repository');
const passwordRecoveryRepository = require('../repositories/passwordRecovery.repository');
const mailService = require('./mail.service');
const { hashPassword } = require('../utils/password');
const config = require('../config/passwordRecovery');
const {
  validateForgotPasswordPayload,
  validateVerifyResetOtpPayload,
  validateResetPasswordPayload
} = require('../validators/auth.validator');

const GENERIC_MESSAGE = 'Nếu email tồn tại, mã OTP đã được gửi.';

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  error.expose = code === 'PASSWORD_RECOVERY_UNAVAILABLE';
  return error;
}

function addSeconds(seconds) {
  return new Date(Date.now() + seconds * 1000);
}

function createOtp() {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

function hmacOtp(userId, otp, pepper) {
  return crypto
    .createHmac('sha256', pepper)
    .update(`${userId}:${otp}`)
    .digest('hex');
}

function hashResetToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length
    && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createPasswordRecoveryService(dependencies = {}) {
  const users = dependencies.userRepository || userRepository;
  const requests = dependencies.passwordRecoveryRepository
    || passwordRecoveryRepository;
  const mailer = dependencies.mailService || mailService;
  const passwordHasher = dependencies.hashPassword || hashPassword;
  const settings = dependencies.config || config;
  const now = dependencies.now || (() => new Date());

  function assertOperational() {
    if (!settings.pepper || !mailer.isConfigured?.()) {
      throw createHttpError(
        503,
        'Dịch vụ khôi phục mật khẩu hiện chưa khả dụng.',
        'PASSWORD_RECOVERY_UNAVAILABLE'
      );
    }
  }

  async function forgotPassword(payload, requestIp) {
    const { email } = validateForgotPasswordPayload(payload);
    assertOperational();
    const user = await users.findByEmail(email);
    if (!user || user.status !== 'ACTIVE') {
      return { message: GENERIC_MESSAGE };
    }

    const latest = await requests.findLatestRequestByUserId(user.id);
    if (
      latest
      && !latest.used_at
      && !latest.invalidated_at
      && now() - new Date(latest.created_at)
        < settings.resendCooldownSeconds * 1000
    ) {
      return { message: GENERIC_MESSAGE };
    }

    const otp = createOtp();
    const otpHash = hmacOtp(user.id, otp, settings.pepper);
    await requests.invalidateActiveRequests(user.id);
    const requestId = await requests.createRequest({
      userId: user.id,
      otpHash,
      otpExpiresAt: addSeconds(settings.otpTtlSeconds),
      requestIp
    });

    try {
      await mailer.sendPasswordResetOtp({
        email: user.email,
        otp,
        expiresInSeconds: settings.otpTtlSeconds
      });
    } catch (error) {
      await requests.invalidateRequest(requestId);
      return { message: GENERIC_MESSAGE };
    }
    return { message: GENERIC_MESSAGE };
  }

  async function verifyResetOtp(payload) {
    const { email, otp } = validateVerifyResetOtpPayload(payload);
    if (!settings.pepper) {
      throw createHttpError(
        503,
        'Dịch vụ khôi phục mật khẩu hiện chưa khả dụng.',
        'PASSWORD_RECOVERY_UNAVAILABLE'
      );
    }
    const user = await users.findByEmail(email);
    if (!user || user.status !== 'ACTIVE') {
      throw createHttpError(400, 'Mã OTP không hợp lệ hoặc đã hết hạn.', 'INVALID_RESET_OTP');
    }
    const request = await requests.findLatestRequestByUserId(user.id);
    const invalid = !request
      || request.used_at
      || request.invalidated_at
      || request.otp_verified_at
      || new Date(request.otp_expires_at) <= now()
      || Number(request.otp_attempts) >= settings.maxAttempts;
    if (invalid) {
      throw createHttpError(400, 'Mã OTP không hợp lệ hoặc đã hết hạn.', 'INVALID_RESET_OTP');
    }

    const expected = hmacOtp(user.id, otp, settings.pepper);
    if (!safeEqual(expected, request.otp_hash)) {
      await requests.recordFailedAttempt(request.id, settings.maxAttempts);
      throw createHttpError(400, 'Mã OTP không hợp lệ hoặc đã hết hạn.', 'INVALID_RESET_OTP');
    }

    const resetToken = crypto.randomBytes(48).toString('base64url');
    const accepted = await requests.markOtpVerified({
      requestId: request.id,
      resetTokenHash: hashResetToken(resetToken),
      resetTokenExpiresAt: addSeconds(settings.tokenTtlSeconds)
    });
    if (!accepted) {
      throw createHttpError(400, 'Mã OTP không hợp lệ hoặc đã hết hạn.', 'INVALID_RESET_OTP');
    }
    return {
      resetToken,
      expiresIn: settings.tokenTtlSeconds
    };
  }

  async function resetPassword(payload) {
    const { resetToken, newPassword } = validateResetPasswordPayload(payload);
    const passwordHash = await passwordHasher(newPassword);
    const updated = await requests.resetPasswordWithToken({
      tokenHash: hashResetToken(resetToken),
      passwordHash
    });
    if (!updated) {
      throw createHttpError(
        400,
        'Reset token không hợp lệ hoặc đã hết hạn.',
        'INVALID_RESET_TOKEN'
      );
    }
    return {
      message: 'Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại.'
    };
  }

  return {
    forgotPassword,
    verifyResetOtp,
    resetPassword
  };
}

module.exports = {
  GENERIC_MESSAGE,
  createOtp,
  hmacOtp,
  hashResetToken,
  createPasswordRecoveryService,
  ...createPasswordRecoveryService()
};
