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

async function sendOtpEmail({ email, subject, otp, expiresInSeconds, purposeText, ignoreText }) {
  const config = smtpConfiguration();
  if (!isConfigured(config)) {
    const error = new Error('Email delivery is not configured');
    error.code = 'SMTP_UNAVAILABLE';
    throw error;
  }

  const minutes = Math.max(1, Math.ceil(expiresInSeconds / 60));
  const transport = createTransport(config);
  await transport.sendMail({
    from: { name: config.fromName, address: config.fromEmail },
    to: email,
    subject,
    text: [
      'K-Square',
      '',
      `${purposeText}: ${otp}`,
      `Mã có hiệu lực trong ${minutes} phút.`,
      '',
      ignoreText
    ].join('\n')
  });
}

async function sendPasswordResetOtp({ email, otp, expiresInSeconds }) {
  return sendOtpEmail({
    email,
    otp,
    expiresInSeconds,
    subject: 'Mã OTP đặt lại mật khẩu K-Square',
    purposeText: 'Mã OTP đặt lại mật khẩu của bạn là',
    ignoreText: 'Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.'
  });
}

async function sendEmailVerificationOtp({ email, otp, expiresInSeconds }) {
  return sendOtpEmail({
    email,
    otp,
    expiresInSeconds,
    subject: 'Xác nhận email K-Square',
    purposeText: 'Mã OTP xác nhận email của bạn là',
    ignoreText: 'Nếu bạn không tạo tài khoản K-Square, hãy bỏ qua email này.'
  });
}

module.exports = {
  smtpConfiguration,
  isConfigured,
  sendPasswordResetOtp,
  sendEmailVerificationOtp
};
