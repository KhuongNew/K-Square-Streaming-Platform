function createValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function assertObject(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createValidationError('Request body must be a JSON object');
  }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

function validateRegisterPayload(payload) {
  assertObject(payload);

  const email = normalizeEmail(payload.email);
  const password = payload.password;
  const displayName = payload.displayName ? String(payload.displayName).trim() : undefined;

  if (!validateEmail(email)) {
    throw createValidationError('A valid email is required');
  }

  if (!validatePassword(password)) {
    throw createValidationError('Password must be between 8 and 128 characters');
  }

  if (displayName !== undefined && displayName.length > 100) {
    throw createValidationError('Display name must be 100 characters or fewer');
  }

  return {
    email,
    password,
    displayName
  };
}

function validateLoginPayload(payload) {
  assertObject(payload);

  const email = normalizeEmail(payload.email);
  const password = payload.password;

  if (!validateEmail(email) || typeof password !== 'string' || password.length === 0) {
    throw createValidationError('Email and password are required');
  }

  return {
    email,
    password
  };
}

function validateRefreshPayload(payload) {
  assertObject(payload);

  if (!payload.refreshToken || typeof payload.refreshToken !== 'string') {
    throw createValidationError('Refresh token is required');
  }

  return {
    refreshToken: payload.refreshToken
  };
}

function validateForgotPasswordPayload(payload) {
  assertObject(payload);
  const email = normalizeEmail(payload.email);
  if (!validateEmail(email)) {
    throw createValidationError('A valid email is required');
  }
  return { email };
}

function validateVerifyResetOtpPayload(payload) {
  const { email } = validateForgotPasswordPayload(payload);
  const otp = String(payload.otp || '').trim();
  if (!/^\d{6}$/.test(otp)) {
    throw createValidationError('OTP must contain exactly 6 digits');
  }
  return { email, otp };
}

function validateResetPasswordPayload(payload) {
  assertObject(payload);
  const resetToken = String(payload.resetToken || '').trim();
  if (resetToken.length < 32) {
    throw createValidationError('A valid reset token is required');
  }
  if (!validatePassword(payload.newPassword)) {
    throw createValidationError('Password must be between 8 and 128 characters');
  }
  return {
    resetToken,
    newPassword: payload.newPassword
  };
}

function validateVerifyEmailPayload(payload) {
  const { email } = validateForgotPasswordPayload(payload);
  const otp = String(payload.otp || '').trim();
  if (!/^\d{6}$/.test(otp)) {
    throw createValidationError('OTP must contain exactly 6 digits');
  }
  return { email, otp };
}

function validateChangePasswordPayload(payload) {
  assertObject(payload);

  if (typeof payload.currentPassword !== 'string' || !payload.currentPassword) {
    throw createValidationError('Current password is required');
  }

  if (!validatePassword(payload.newPassword)) {
    throw createValidationError('Password must be between 8 and 128 characters');
  }

  if (payload.currentPassword === payload.newPassword) {
    throw createValidationError('New password must be different from the current password');
  }

  return {
    currentPassword: payload.currentPassword,
    newPassword: payload.newPassword
  };
}

module.exports = {
  validateRegisterPayload,
  validateLoginPayload,
  validateRefreshPayload,
  validateForgotPasswordPayload,
  validateVerifyResetOtpPayload,
  validateResetPasswordPayload,
  validateVerifyEmailPayload,
  validateChangePasswordPayload
};
