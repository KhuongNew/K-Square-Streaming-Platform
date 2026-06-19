import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  requestPasswordReset, // API cho bước 1 và resend: POST /api/auth/forgot-password
  verifyPasswordResetOtp, // API cho bước 2: POST /api/auth/verify-reset-otp
  resetPassword // API cho bước 3: POST /api/auth/reset-password
} from '../services/authApi';
import '../assets/css/ForgotPassword.css';

const RESEND_SECONDS = 60;

function ForgotPassword() {
  const navigate = useNavigate();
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

  // Bộ đếm ngược 60 giây để gửi lại OTP
  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCountdown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  // Tự động focus vào input tương ứng với từng bước
  useEffect(() => {
    if (step === 1) emailRef.current?.focus();
    if (step === 2) otpRef.current?.focus();
    if (step === 3) passwordRef.current?.focus();
  }, [step]);

  function clearStatus() {
    setStatus({ type: '', message: '' });
  }

  function goBack() {
    navigate('/login'); // Chuyển hướng quay lại trang Login
  }

  // BƯỚC 1: POST /api/auth/forgot-password
  async function submitEmail(event) {
    event.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    clearStatus();
    try {
      const result = await requestPasswordReset(email.trim());
      setStatus({ type: 'success', message: result.message || 'Mã OTP đã được gửi đến email của bạn.' });
      setCountdown(RESEND_SECONDS);
      setStep(2);
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Gửi OTP thất bại.' });
    } finally {
      setSubmitting(false);
    }
  }

  // GỬI LẠI OTP (Bước 2): POST /api/auth/forgot-password
  async function resendOtp() {
    if (countdown > 0 || submitting) return;
    setSubmitting(true);
    clearStatus();
    try {
      const result = await requestPasswordReset(email.trim());
      setStatus({ type: 'success', message: result.message || 'Mã OTP mới đã được gửi.' });
      setOtp('');
      setCountdown(RESEND_SECONDS);
      otpRef.current?.focus();
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Gửi lại OTP thất bại.' });
    } finally {
      setSubmitting(false);
    }
  }

  // BƯỚC 2: POST /api/auth/verify-reset-otp
  async function submitOtp(event) {
    event.preventDefault();
    if (otp.length !== 6) return;
    setSubmitting(true);
    clearStatus();
    try {
      const result = await verifyPasswordResetOtp({ email: email.trim(), otp });
      // Giả sử API trả về token để reset hoặc verify thành công
      setResetToken(result.resetToken || ''); 
      setOtp('');
      setStep(3);
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Mã OTP không chính xác hoặc đã hết hạn.' });
    } finally {
      setSubmitting(false);
    }
  }

  // BƯỚC 3: POST /api/auth/reset-password
  async function submitPassword(event) {
    event.preventDefault();
    clearStatus();
    if (passwords.password !== passwords.confirm) {
      setStatus({ type: 'error', message: 'Mật khẩu xác nhận không khớp.' });
      return;
    }
    if (passwords.password.length < 8) {
      setStatus({ type: 'error', message: 'Mật khẩu mới phải có ít nhất 8 ký tự.' });
      return;
    }
    setSubmitting(true);
    try {
      const result = await resetPassword({
        resetToken, // Hoặc email tùy thuộc vào cấu trúc DTO backend của bạn
        email: email.trim(), 
        newPassword: passwords.password
      });
      setResetToken('');
      setPasswords({ password: '', confirm: '' });
      setStatus({ type: 'success', message: result.message || 'Đặt lại mật khẩu thành công.' });
      setStep(4);
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Cập nhật mật khẩu thất bại.' });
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
    <main className="forgot-password-page">
      <div className="forgot-password-shell" role="main">
        <div className="forgot-password-bg-left" aria-hidden="true" />
        <div className="forgot-password-bg-right" aria-hidden="true" />

        <div className="forgot-password-brand">
          <div className="forgot-password-brand-logo">
            <img src="/logo.svg" alt="Ksquare logo" />
          </div>
          <h1 className="forgot-password-brand-title">KSQUARE</h1>
        </div>

        <button className="forgot-password-back-button" onClick={goBack} aria-label="Quay lại">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
        </button>

        <div className="forgot-password-columns">
          <section className="forgot-password-promo">
            <div className="forgot-password-promo-card">
              <h2><span className="pink">Âm nhạc luôn ở đây</span> <br/><span className="white">để chữa lành tâm hồn bạn.</span></h2>
              <p>Đặt lại mật khẩu và tiếp tục hành trình trải nghiệm âm nhạc tuyệt vời.</p>
            </div>

            <div className="forgot-password-images">
              <div className="forgot-password-image forgot-password-image-large">
                <img src="/reset_psw.jpg" alt="Reset password illustration" />
              </div>
            </div>
          </section>

          <section className="forgot-password-form-panel" aria-labelledby="reset-password-title">
            <div className="forgot-password-form-card">
              <div className="forgot-password-form-heading">
                <h2 id="reset-password-title">Quên mật khẩu</h2>
                <p>Đừng lo! Tiến hành các bước để đặt lại mật khẩu của bạn.</p>
              </div>

              {step <= 3 && (
                <ol className="forgot-password-steps" aria-label="Tiến trình khôi phục mật khẩu">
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

              {/* BƯỚC 1: NHẬP EMAIL */}
              {step === 1 && (
                <form onSubmit={submitEmail} className="forgot-password-form" noValidate>
                  <div className="forgot-password-form-group">
                    <label htmlFor="recovery-email">Email</label> 
                    <div className="input-with-icon-wrapper">
                      <span className="input-icon-embed">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
                          <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                          <path d="M22 6l-10 7L2 6" />
                        </svg>
                      </span>
                      <input
                        ref={emailRef}
                        id="recovery-email"
                        type="email"
                        placeholder="Nhập email của bạn"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                      />
                    </div>
                  </div>
                  {status.message && (
                    <p className={`forgot-password-status ${status.type}`} role="alert" aria-live="polite">
                      {status.message}
                    </p>
                  )}
                  <button className="forgot-password-submit" type="submit" disabled={submitting || !email.trim()}>
                    {submitting ? 'Đang gửi...' : 'Gửi mã OTP'}
                  </button>
                  <div className="forgot-password-actions" style={{ justifyContent: 'center', marginTop: '16px' }}>
                    <button className="forgot-password-text-button" type="button" onClick={goBack}>
                      Quay lại Login
                    </button>
                  </div>
                </form>
              )}

              {/* BƯỚC 2: XÁC MINH OTP */}
              {step === 2 && (
                <form onSubmit={submitOtp} className="forgot-password-form" noValidate>
                  <p className="forgot-password-email-info">Mã OTP đã được gửi tới <strong>{email}</strong></p>
                  <p style={{ fontSize: '13px', color: '#888', marginBottom: '16px' }}>ℹ Mã OTP sẽ hết hạn sau 10 phút</p>
                  
                  <div className="forgot-password-form-group">
                    <label htmlFor="recovery-otp">Mã OTP 6 chữ số</label>
                    <input
                      ref={otpRef}
                      id="recovery-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="\d{6}"
                      maxLength="6"
                      placeholder="000000"
                      className="forgot-password-otp-input"
                      value={otp}
                      onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                  </div>
                  {status.message && (
                    <p className={`forgot-password-status ${status.type}`} role="alert" aria-live="polite">
                      {status.message}
                    </p>
                  )}
                  <button className="forgot-password-submit" type="submit" disabled={submitting || otp.length !== 6}>
                    {submitting ? 'Đang xác minh...' : 'Xác nhận OTP'}
                  </button>
                  <div className="forgot-password-actions">
                    <button className="forgot-password-text-button" type="button" onClick={changeEmail}>
                      Đổi email
                    </button>
                    <button
                      className="forgot-password-text-button"
                      type="button"
                      disabled={countdown > 0 || submitting}
                      onClick={resendOtp}
                    >
                      {countdown > 0 ? `Gửi lại sau ${countdown}s` : 'Gửi lại OTP'}
                    </button>
                  </div>
                </form>
              )}

              {/* BƯỚC 3: NHẬP MẬT KHẨU MỚI */}
              {step === 3 && (
                <form onSubmit={submitPassword} className="forgot-password-form" noValidate>
                  <div className="forgot-password-form-group">
                    <label htmlFor="recovery-password">Mật khẩu mới</label>
                    <input
                      ref={passwordRef}
                      id="recovery-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength="8"
                      maxLength="128"
                      placeholder="Nhập mật khẩu mới (ít nhất 8 ký tự)"
                      value={passwords.password}
                      onChange={(event) => setPasswords((value) => ({
                        ...value,
                        password: event.target.value
                      }))}
                      required
                    />
                  </div>
                  <div className="forgot-password-form-group">
                    <label htmlFor="recovery-confirm-password">Xác nhận mật khẩu</label>
                    <input
                      id="recovery-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength="8"
                      maxLength="128"
                      placeholder="Xác nhận lại mật khẩu"
                      value={passwords.confirm}
                      onChange={(event) => setPasswords((value) => ({
                        ...value,
                        confirm: event.target.value
                      }))}
                      required
                    />
                  </div>
                  <label className="forgot-password-password-visibility">
                    <input
                      type="checkbox"
                      checked={showPassword}
                      onChange={(event) => setShowPassword(event.target.checked)}
                    />
                    Hiển thị mật khẩu
                  </label>
                  {status.message && (
                    <p className={`forgot-password-status ${status.type}`} role="alert" aria-live="polite">
                      {status.message}
                    </p>
                  )}
                  <button className="forgot-password-submit" type="submit" disabled={submitting || !passwords.password || !passwords.confirm}>
                    {submitting ? 'Đang cập nhật...' : 'Đặt lại mật khẩu'}
                  </button>
                </form>
              )}

              {/* BƯỚC 4: THÀNH CÔNG */}
              {step === 4 && (
                <div>
                  <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                    <p className="forgot-password-status success" style={{ fontSize: '16px' }}>
                      ✓ Đặt lại mật khẩu thành công!
                    </p>
                  </div>
                  <Link 
                    className="forgot-password-submit" 
                    to="/login" 
                    style={{ display: 'block', textAlign: 'center', textDecoration: 'none', backgroundColor: '#A1276C', color: '#FFFFFF', padding: '15px 0', borderRadius: '4px' }}
                  >
                    Quay về đăng nhập
                  </Link>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

export default ForgotPassword;