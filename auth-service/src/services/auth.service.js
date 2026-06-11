const crypto = require('crypto');

const userRepository = require('../repositories/user.repository');
const { validateRegisterPayload, validateLoginPayload, validateRefreshPayload } = require('../validators/auth.validator');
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

async function register(payload) {
  const value = validateRegisterPayload(payload);
  const existingUser = await userRepository.findByEmail(value.email);

  if (existingUser) {
    throw createHttpError(409, 'Email is already registered', 'EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(value.password);
  const user = await userRepository.createUser({
    email: value.email,
    passwordHash,
    displayName: value.displayName || null
  });

  await userRepository.assignRoleByName(user.id, 'USER');

  const roles = await userRepository.findRolesByUserId(user.id);
  return {
    user: toSafeUser(user, roles)
  };
}

async function login(payload) {
  const value = validateLoginPayload(payload);
  const user = await userRepository.findByEmail(value.email);

  if (!user || user.status !== 'ACTIVE') {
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

module.exports = {
  register,
  login,
  refresh,
  getCurrentUser,
  logout
};
