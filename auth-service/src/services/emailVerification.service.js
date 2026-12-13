const crypto = require('crypto');

const userRepository = require('../repositories/user.repository');
const emailVerificationRepository = require('../repositories/emailVerification.repository');
const mailService = require('./mail.service');
const {
  validateForgotPasswordPayload,
  validateVerifyEmailPayload
} = require('../validators/auth.validator');

const GENERIC_MESSAGE = 'Nếu email cần xác nhận, liên kết xác nhận đã được gửi.';

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function frontendBaseUrl() {
  const paymentResultUrl = String(process.env.PUBLIC_FRONTEND_PAYMENT_RESULT_URL || '').trim();
  const fromPayment = paymentResultUrl
    ? paymentResultUrl.replace(/\/subscription\/?$/i, '')
    : '';
  return String(
    process.env.PUBLIC_FRONTEND_URL
    || process.env.PUBLIC_FRONTEND_ORIGIN
    || process.env.CORS_ORIGIN
    || fromPayment
    || 'http://localhost:5173'
  ).trim().replace(/\/+$/, '');
}

function settings() {
  return {
    tokenTtlSeconds: positiveInteger(
      process.env.EMAIL_VERIFICATION_TOKEN_TTL_SECONDS
      || process.env.EMAIL_VERIFICATION_OTP_TTL_SECONDS,
      600
    ),
    resendCooldownSeconds: positiveInteger(process.env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS, 60),
    maxAttempts: positiveInteger(process.env.EMAIL_VERIFICATION_MAX_ATTEMPTS, 5),
    pepper: String(
      process.env.EMAIL_VERIFICATION_PEPPER
      || process.env.PASSWORD_RESET_PEPPER
      || 'dev_email_verification_pepper'
    ),
    frontendBaseUrl: frontendBaseUrl()
  };
}

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  error.expose = code === 'EMAIL_VERIFICATION_UNAVAILABLE';
  return error;
}

function addSeconds(seconds) {
  return new Date(Date.now() + seconds * 1000);
}

function createVerificationToken() {
  return crypto.randomBytes(48).toString('base64url');
}

function hashVerificationToken(token, pepper) {
  return crypto
    .createHmac('sha256', pepper)
    .update(token)
    .digest('hex');
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length
    && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createEmailVerificationService(dependencies = {}) {
  const users = dependencies.userRepository || userRepository;
  const requests = dependencies.emailVerificationRepository || emailVerificationRepository;
  const mailer = dependencies.mailService || mailService;
  const getSettings = dependencies.settings || settings;
  const now = dependencies.now || (() => new Date());

  function assertOperational() {
    if (!mailer.isConfigured?.()) {
      throw createHttpError(
        503,
        'Dịch vụ xác nhận email hiện chưa khả dụng.',
        'EMAIL_VERIFICATION_UNAVAILABLE'
      );
    }
  }

  async function sendVerificationEmail(user, requestIp) {
    const config = getSettings();
    assertOperational();

    const latest = await requests.findLatestRequestByUserId(user.id);
    if (
      latest
      && !latest.verified_at
      && !latest.invalidated_at
      && now() - new Date(latest.created_at) < config.resendCooldownSeconds * 1000
    ) {
      return { message: GENERIC_MESSAGE };
    }

    const token = createVerificationToken();
    const tokenHash = hashVerificationToken(token, config.pepper);
    await requests.invalidateActiveRequests(user.id);
    const requestId = await requests.createRequest({
      userId: user.id,
      otpHash: tokenHash,
      otpExpiresAt: addSeconds(config.tokenTtlSeconds),
      requestIp
    });

    const verificationUrl = `${config.frontendBaseUrl}/verify-email?token=${encodeURIComponent(token)}`;

    try {
      await mailer.sendEmailVerificationLink({
        email: user.email,
        verificationUrl,
        expiresInSeconds: config.tokenTtlSeconds
      });
    } catch (error) {
      await requests.invalidateRequest(requestId);
      throw createHttpError(
        503,
        'Không gửi được email xác nhận. Vui lòng thử lại sau.',
        'EMAIL_VERIFICATION_UNAVAILABLE'
      );
    }

    return { message: GENERIC_MESSAGE };
  }

  async function resendVerification(payload, requestIp) {
    const { email } = validateForgotPasswordPayload(payload);
    assertOperational();
    const user = await users.findByEmail(email);
    if (!user || user.status !== 'PENDING_EMAIL') {
      return { message: GENERIC_MESSAGE };
    }
    return sendVerificationEmail(user, requestIp);
  }

  async function verifyEmail(payload) {
    const { token } = validateVerifyEmailPayload(payload);
    const config = getSettings();
    const tokenHash = hashVerificationToken(token, config.pepper);
    const request = await requests.findByTokenHash(tokenHash);

    const invalid = !request
      || request.verified_at
      || request.invalidated_at
      || new Date(request.otp_expires_at) <= now()
      || Number(request.otp_attempts) >= config.maxAttempts;
    if (invalid || !safeEqual(tokenHash, request?.otp_hash)) {
      throw createHttpError(400, 'Liên kết xác nhận không hợp lệ hoặc đã hết hạn.', 'INVALID_EMAIL_VERIFICATION_LINK');
    }

    const user = await users.findById(request.user_id);
    if (!user) {
      throw createHttpError(400, 'Liên kết xác nhận không hợp lệ hoặc đã hết hạn.', 'INVALID_EMAIL_VERIFICATION_LINK');
    }
    if (user.status === 'ACTIVE') {
      return {
        message: 'Email đã được xác nhận.',
        user
      };
    }
    if (user.status !== 'PENDING_EMAIL') {
      throw createHttpError(400, 'Tài khoản không thể xác nhận email.', 'EMAIL_NOT_VERIFIABLE');
    }

    const marked = await requests.markVerified(request.id);
    if (!marked) {
      throw createHttpError(400, 'Liên kết xác nhận không hợp lệ hoặc đã hết hạn.', 'INVALID_EMAIL_VERIFICATION_LINK');
    }

    const verifiedUser = await users.markEmailVerified(user.id);
    return {
      message: 'Email đã được xác nhận. Bạn có thể đăng nhập.',
      user: verifiedUser
    };
  }

  return {
    sendVerificationEmail,
    resendVerification,
    verifyEmail
  };
}

module.exports = {
  GENERIC_MESSAGE,
  createEmailVerificationService,
  createVerificationToken,
  hashVerificationToken,
  ...createEmailVerificationService()
};
