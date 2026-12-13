const crypto = require('crypto');

const userRepository = require('../repositories/user.repository');
const emailVerificationService = require('./emailVerification.service');
const {
  validateRegisterPayload,
  validateLoginPayload,
  validateRefreshPayload,
  validateChangePasswordPayload
} = require('../validators/auth.validator');
const { hashPassword, comparePassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function toSafeUser(user, roles = []) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    status: user.status,
    emailVerifiedAt: user.email_verified_at,
    roles,
    createdAt: user.created_at,
    updatedAt: user.updated_at
  };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createRefreshToken() {
  return crypto.randomBytes(48).toString('hex');
}

function getRefreshTokenExpiry() {
  const days = Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS || 30);
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + days);
  return expiresAt;
}

async function buildAuthResponse(user) {
  const roles = await userRepository.findRolesByUserId(user.id);
  const safeUser = toSafeUser(user, roles);
  const accessToken = signAccessToken({
    sub: String(user.id),
    email: user.email,
    roles
  });
  const refreshToken = createRefreshToken();

  await userRepository.createRefreshToken({
    userId: user.id,
    tokenHash: hashToken(refreshToken),
    expiresAt: getRefreshTokenExpiry()
  });

  return {
    accessToken,
    refreshToken,
    user: safeUser
  };
}

async function register(payload, requestIp) {
  const value = validateRegisterPayload(payload);
  const existingUser = await userRepository.findByEmail(value.email);

  if (existingUser) {
    if (existingUser.status === 'PENDING_EMAIL') {
      await emailVerificationService.sendVerificationEmail(existingUser, requestIp);
      return {
        user: toSafeUser(existingUser, await userRepository.findRolesByUserId(existingUser.id)),
        emailVerificationRequired: true,
        message: 'Tài khoản đã tồn tại nhưng chưa xác nhận email. Liên kết xác nhận mới đã được gửi.'
      };
    }
    throw createHttpError(409, 'Email is already registered', 'EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(value.password);
  const user = await userRepository.createUser({
    email: value.email,
    passwordHash,
    displayName: value.displayName || null
  });

  await userRepository.assignRoleByName(user.id, 'USER');

  try {
    await emailVerificationService.sendVerificationEmail(user, requestIp);
    const roles = await userRepository.findRolesByUserId(user.id);
    return {
      user: toSafeUser(user, roles),
      emailVerificationRequired: true,
      message: 'Tài khoản đã được tạo. Vui lòng kiểm tra email và bấm nút xác nhận.'
    };
  } catch (error) {
    await userRepository.deleteById(user.id);
    throw error;
  }
}

async function login(payload) {
  const value = validateLoginPayload(payload);
  const user = await userRepository.findByEmail(value.email);

  if (!user) {
    throw createHttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.status === 'PENDING_EMAIL') {
    throw createHttpError(403, 'Email has not been verified', 'EMAIL_NOT_VERIFIED');
  }

  if (user.status !== 'ACTIVE') {
    throw createHttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const passwordMatches = await comparePassword(value.password, user.password_hash);
  if (!passwordMatches) {
    throw createHttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  return buildAuthResponse(user);
}

async function refresh(payload) {
  const value = validateRefreshPayload(payload);
  const tokenHash = hashToken(value.refreshToken);
  const tokenRecord = await userRepository.findRefreshToken(tokenHash);

  if (!tokenRecord || tokenRecord.revoked_at || new Date(tokenRecord.expires_at) <= new Date()) {
    throw createHttpError(401, 'Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  const user = await userRepository.findById(tokenRecord.user_id);
  if (!user || user.status !== 'ACTIVE') {
    throw createHttpError(401, 'Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  const roles = await userRepository.findRolesByUserId(user.id);
  const accessToken = signAccessToken({
    sub: String(user.id),
    email: user.email,
    roles
  });

  return {
    accessToken,
    user: toSafeUser(user, roles)
  };
}

async function getCurrentUser(userId) {
  const user = await userRepository.findById(userId);
  if (!user || user.status !== 'ACTIVE') {
    throw createHttpError(404, 'User not found', 'USER_NOT_FOUND');
  }

  const roles = await userRepository.findRolesByUserId(user.id);
  return toSafeUser(user, roles);
}

async function logout(payload = {}) {
  if (payload.refreshToken) {
    await userRepository.revokeRefreshToken(hashToken(payload.refreshToken));
  }
}

async function changePassword(userId, payload) {
  const value = validateChangePasswordPayload(payload);
  const user = await userRepository.findById(userId);
  if (!user || user.status !== 'ACTIVE') {
    throw createHttpError(404, 'User not found', 'USER_NOT_FOUND');
  }

  const passwordMatches = await comparePassword(value.currentPassword, user.password_hash);
  if (!passwordMatches) {
    throw createHttpError(400, 'Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
  }

  const passwordHash = await hashPassword(value.newPassword);
  await userRepository.updatePassword(user.id, passwordHash);
  await userRepository.revokeRefreshTokensForUser(user.id);

  return {
    message: 'Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại.'
  };
}

module.exports = {
  register,
  login,
  refresh,
  getCurrentUser,
  logout,
  changePassword
};
