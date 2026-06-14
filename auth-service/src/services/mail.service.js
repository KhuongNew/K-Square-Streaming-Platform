const nodemailer = require('nodemailer');

function smtpConfiguration() {
  return {
    enabled: String(process.env.SMTP_ENABLED || 'false').toLowerCase() === 'true',
    host: String(process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
    user: String(process.env.SMTP_USER || '').trim(),
    pass: String(process.env.SMTP_PASS || ''),
    fromName: String(process.env.SMTP_FROM_NAME || 'K-Square').trim(),
    fromEmail: String(process.env.SMTP_FROM_EMAIL || '').trim()
  };
}

function isConfigured(config = smtpConfiguration()) {
  return Boolean(
    config.enabled
    && config.host
    && Number.isSafeInteger(config.port)
    && config.port > 0
    && config.fromEmail
  );
}

function createTransport(config = smtpConfiguration()) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined
  });
}

async function sendPasswordResetOtp({ email, otp, expiresInSeconds }) {
  const config = smtpConfiguration();
  if (!isConfigured(config)) {
    const error = new Error('Password recovery email is not configured');
    error.code = 'SMTP_UNAVAILABLE';
    throw error;
  }
  const minutes = Math.max(1, Math.ceil(expiresInSeconds / 60));
  const transport = createTransport(config);
  await transport.sendMail({
    from: { name: config.fromName, address: config.fromEmail },
    to: email,
    subject: 'Mã OTP đặt lại mật khẩu K-Square',
    text: [
      'K-Square',
      '',
      `Mã OTP đặt lại mật khẩu của bạn là: ${otp}`,
      `Mã có hiệu lực trong ${minutes} phút.`,
      '',
      'Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.'
    ].join('\n')
  });
}

module.exports = {
  smtpConfiguration,
  isConfigured,
  sendPasswordResetOtp
};
