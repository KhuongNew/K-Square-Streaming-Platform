function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

module.exports = {
  otpTtlSeconds: positiveInteger(process.env.PASSWORD_RESET_OTP_TTL_SECONDS, 600),
  tokenTtlSeconds: positiveInteger(process.env.PASSWORD_RESET_TOKEN_TTL_SECONDS, 600),
  resendCooldownSeconds: positiveInteger(
    process.env.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS,
    60
  ),
  maxAttempts: positiveInteger(process.env.PASSWORD_RESET_MAX_ATTEMPTS, 5),
  pepper: String(process.env.PASSWORD_RESET_PEPPER || ''),
  smtpEnabled: String(process.env.SMTP_ENABLED || 'false').toLowerCase() === 'true'
};
