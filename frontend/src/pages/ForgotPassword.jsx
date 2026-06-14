import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  requestPasswordReset,
  resetPassword,
  verifyPasswordResetOtp
} from '../services/authApi';

const RESEND_SECONDS = 60;

function ForgotPassword() {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [passwords, setPasswords] = useState({ password: '', confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });
  const emailRef = useRef(null);
  const otpRef = useRef(null);
  const passwordRef = useRef(null);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCountdown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  useEffect(() => {
    if (step === 1) emailRef.current?.focus();
    if (step === 2) otpRef.current?.focus();
    if (step === 3) passwordRef.current?.focus();
  }, [step]);

  function clearStatus() {
    setStatus({ type: '', message: '' });
  }

  async function submitEmail(event) {
    event.preventDefault();
    setSubmitting(true);
    clearStatus();
    try {
      const result = await requestPasswordReset(email.trim());
      setStatus({ type: 'success', message: result.message });
      setCountdown(RESEND_SECONDS);
      setStep(2);
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    } finally {
      setSubmitting(false);
    }
  }

  async function resendOtp() {
    if (countdown > 0 || submitting) return;
    setSubmitting(true);
    clearStatus();
    try {
      const result = await requestPasswordReset(email);
      setStatus({ type: 'success', message: result.message });
      setOtp('');
      setCountdown(RESEND_SECONDS);
      otpRef.current?.focus();
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitOtp(event) {
    event.preventDefault();
    setSubmitting(true);
    clearStatus();
    try {
      const result = await verifyPasswordResetOtp({ email, otp });
      setResetToken(result.resetToken);
      setOtp('');
      setStep(3);
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitPassword(event) {
    event.preventDefault();
    clearStatus();
    if (passwords.password !== passwords.confirm) {
      setStatus({ type: 'error', message: 'Mật khẩu xác nhận không khớp.' });
      return;
    }
    setSubmitting(true);
    try {
      const result = await resetPassword({
        resetToken,
        newPassword: passwords.password
      });
      setResetToken('');
      setPasswords({ password: '', confirm: '' });
      setStatus({ type: 'success', message: result.message });
      setStep(4);
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    } finally {
      setSubmitting(false);
    }
  }

  function changeEmail() {
    setStep(1);
    setOtp('');
    setResetToken('');
    setCountdown(0);
    clearStatus();
  }

  return (
    <div className="page form-page">
      <section className="form-panel recovery-panel" aria-labelledby="recovery-title">
        <p className="eyebrow">Account recovery</p>
        <h1 id="recovery-title">Quên mật khẩu</h1>

        {step <= 3 && (
          <ol className="recovery-steps" aria-label="Tiến trình khôi phục mật khẩu">
            {['Email', 'OTP', 'Mật khẩu mới'].map((label, index) => (
              <li
                key={label}
                className={step === index + 1 ? 'active' : step > index + 1 ? 'complete' : ''}
                aria-current={step === index + 1 ? 'step' : undefined}
              >
                <span>{index + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        )}

        {step === 1 && (
          <form onSubmit={submitEmail}>
            <label htmlFor="recovery-email">
              Email
              <input
                ref={emailRef}
                id="recovery-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <button className="button button-primary button-full" disabled={submitting}>
              {submitting ? 'Đang gửi...' : 'Gửi mã OTP'}
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={submitOtp}>
            <p className="recovery-email">Mã được gửi tới <strong>{email}</strong></p>
            <label htmlFor="recovery-otp">
              Mã OTP 6 chữ số
              <input
                ref={otpRef}
                id="recovery-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength="6"
                value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
            </label>
            <button className="button button-primary button-full" disabled={submitting || otp.length !== 6}>
              {submitting ? 'Đang xác minh...' : 'Xác minh OTP'}
            </button>
            <div className="recovery-actions">
              <button className="text-button" type="button" onClick={changeEmail}>
                Đổi email
              </button>
              <button
                className="text-button"
                type="button"
                disabled={countdown > 0 || submitting}
                onClick={resendOtp}
              >
                {countdown > 0 ? `Gửi lại sau ${countdown}s` : 'Gửi lại OTP'}
              </button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={submitPassword}>
            <label htmlFor="recovery-password">
              Mật khẩu mới
              <input
                ref={passwordRef}
                id="recovery-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength="8"
                maxLength="128"
                value={passwords.password}
                onChange={(event) => setPasswords((value) => ({
                  ...value,
                  password: event.target.value
                }))}
                required
              />
            </label>
            <label htmlFor="recovery-confirm-password">
              Xác nhận mật khẩu
              <input
                id="recovery-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength="8"
                maxLength="128"
                value={passwords.confirm}
                onChange={(event) => setPasswords((value) => ({
                  ...value,
                  confirm: event.target.value
                }))}
                required
              />
            </label>
            <label className="password-visibility">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(event) => setShowPassword(event.target.checked)}
              />
              Hiển thị mật khẩu
            </label>
            <button className="button button-primary button-full" disabled={submitting}>
              {submitting ? 'Đang cập nhật...' : 'Đặt mật khẩu mới'}
            </button>
          </form>
        )}

        {status.message && (
          <p
            className={`form-status ${status.type}`}
            role={status.type === 'error' ? 'alert' : 'status'}
            aria-live="polite"
          >
            {status.message}
          </p>
        )}

        {step === 4 ? (
          <Link className="button button-primary button-full recovery-login" to="/login">
            Quay về đăng nhập
          </Link>
        ) : (
          <p className="form-footnote"><Link to="/login">Quay về đăng nhập</Link></p>
        )}
      </section>
    </div>
  );
}

export default ForgotPassword;
