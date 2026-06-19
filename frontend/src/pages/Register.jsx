import { useState } from 'react';
import { Link } from 'react-router-dom';
import '../assets/css/Register.css';

import { registerAccount } from '../services/authApi';

function InputRow({ children, iconSrc, className }) {
  return (
    <div className={`input-row ${className || ''}`}>
      {iconSrc && (
        <span className="input-icon" aria-hidden>
          <img src={iconSrc} alt="" />
        </span>
      )}
      {children}
    </div>
  );
}

function Register() {
  const [form, setForm] = useState({ email: '', password: '', confirmPassword: '', name: '' });
  const [status, setStatus] = useState({ type: '', message: '' });
  const [submitting, setSubmitting] = useState(false);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setStatus({ type: '', message: '' });

    if (form.password !== form.confirmPassword) {
      setStatus({ type: 'error', message: 'Mật khẩu xác nhận không khớp.' });
      return;
    }

    if (form.password.length < 8) {
      setStatus({ type: 'error', message: 'Mật khẩu phải có ít nhất 8 ký tự.' });
      return;
    }

    setSubmitting(true);
    try {
      // Gọi API POST /api/auth/register thông qua service authApi
      const result = await registerAccount({
        email: form.email,
        password: form.password,
        displayName: form.name || undefined
      });
      setStatus({ type: 'success', message: `Tạo tài khoản thành công cho ${result?.user?.email || form.email}.` });
      setForm({ email: '', password: '', confirmPassword: '', name: '' });
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Đã có lỗi xảy ra.' });
    } finally {
      setSubmitting(false);
    }
  }

  const jellyfish = '/signup0.jpg';
  const catArt = '/signup.jpg';
  const iconUser = '/user.svg';
  const iconMail = '/mail.svg';
  const iconLock = '/lock.svg';
  const iconEye = '/eye-key-look-password.svg';
  const iconEyeOff = '/eye-off.svg';

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  return (
    <div className="register-page">
      <div className="register-card">
        <div className="register-brand">
          <div className="register-brand-logo">
            <img src="/logo.svg" alt="Ksquare logo" />
          </div>
          <h1 className="register-brand-title">KSQUARE</h1>
        </div>

        <div className="register-inner">
          <aside className="left">
            <h2 className="headline"><span className="pink">Đăng Ký</span> <span className="black">Tài Khoản</span></h2>
            <p className="sub">Tham gia ngay để khám phá những bài hát mới và trải nghiệm âm nhạc không giới hạn.</p>

            <form className="form" onSubmit={handleSubmit}>
              <InputRow iconSrc={iconUser}>
                <input name="name" placeholder="Họ và tên" value={form.name} onChange={updateField} />
              </InputRow>

              <InputRow iconSrc={iconMail}>
                <input name="email" type="email" placeholder="Email" value={form.email} onChange={updateField} />
              </InputRow>

              <InputRow iconSrc={iconLock}>
                <input name="password" type={showPassword ? 'text' : 'password'} placeholder="Mật khẩu" value={form.password} onChange={updateField} />
                <button type="button" className="eye" aria-label="Toggle password visibility" onClick={() => setShowPassword((s) => !s)}>
                  <img src={showPassword ? iconEye : iconEyeOff} alt="toggle" />
                </button>
              </InputRow>

              <InputRow className="mb" iconSrc={iconLock}>
                <input name="confirmPassword" type={showConfirmPassword ? 'text' : 'password'} placeholder="Xác nhận mật khẩu" value={form.confirmPassword} onChange={updateField} />
                <button type="button" className="eye" aria-label="Toggle confirm visibility" onClick={() => setShowConfirmPassword((s) => !s)}>
                  <img src={showConfirmPassword ? iconEye : iconEyeOff} alt="toggle" />
                </button>
              </InputRow>

              {status.message && <div className={`form-status ${status.type}`}>{status.message}</div>}

              <button className="btn primary" type="submit" disabled={submitting || !form.email.trim() || !form.password || form.password !== form.confirmPassword || form.password.length < 8}>{submitting ? 'Đang gửi...' : 'Đăng Ký'}</button>

              <div className="divider"><span>hoặc</span></div>
              <p className="foot center">Đã có tài khoản? <Link to="/login" className="link-pink">Đăng nhập</Link></p>
            </form>
          </aside>

          <aside className="right">
            <div className="right-top">
              <img src={jellyfish} alt="art" className="image small" />
              <div className="promo">
                <h3><span className="pink">Music</span> <br/> <span className="white">is your</span> <br/> <span className="blue">escape</span></h3>
                <p className="right-sub">Nghe nhạc bạn yêu thích Mọi lúc, mọi nơi.</p>
              </div>
            </div>

            <img src={catArt} alt="art2" className="image large" />
          </aside>
        </div>
      </div>
    </div>
  );
}

export default Register;