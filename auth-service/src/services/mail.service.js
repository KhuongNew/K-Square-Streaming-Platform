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

async function sendEmailVerificationLink({ email, verificationUrl, expiresInSeconds }) {
  const config = smtpConfiguration();
  if (!isConfigured(config)) {
    const error = new Error('Email verification is not configured');
    error.code = 'SMTP_UNAVAILABLE';
    throw error;
  }

  const minutes = Math.max(1, Math.ceil(expiresInSeconds / 60));
  const transport = createTransport(config);
  await transport.sendMail({
    from: { name: config.fromName, address: config.fromEmail },
    to: email,
    subject: 'Xác nhận email K-Square',
    text: [
      'K-Square',
      '',
      'Bấm vào liên kết bên dưới để xác nhận email của bạn:',
      verificationUrl,
      '',
      `Liên kết có hiệu lực trong ${minutes} phút.`,
      '',
      'Nếu bạn không tạo tài khoản K-Square, hãy bỏ qua email này.'
    ].join('\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#111">',
      '<h2>Xác nhận email K-Square</h2>',
      '<p>Bấm nút bên dưới để xác nhận email của bạn.</p>',
      `<p><a href="${verificationUrl}" style="display:inline-block;padding:12px 18px;background:#ee10b0;color:#fff;text-decoration:none;border-radius:8px;font-weight:700">Xác nhận email</a></p>`,
      `<p>Liên kết có hiệu lực trong ${minutes} phút.</p>`,
      '<p>Nếu bạn không tạo tài khoản K-Square, hãy bỏ qua email này.</p>',
      '</div>'
    ].join('')
  });
}

module.exports = {
  smtpConfiguration,
  isConfigured,
  sendPasswordResetOtp,
  sendEmailVerificationLink
};
