import { useState } from 'react';
import { Link } from 'react-router-dom';
import '../assets/css/Register.css';
import { registerAccount } from '../services/authApi';

function validateForm(form) {
  const errors = {};
  if (!form.name.trim()) {
    errors.name = 'Vui lòng nhập họ và tên.';
  }
  if (!form.email.trim()) {
    errors.email = 'Vui lòng nhập email.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
    errors.email = 'Email không hợp lệ.';
  }
  if (!form.password) {
    errors.password = 'Vui lòng nhập mật khẩu.';
  } else if (form.password.length < 8) {
    errors.password = 'Mật khẩu phải có ít nhất 8 ký tự.';
  }
  if (!form.confirmPassword) {
    errors.confirmPassword = 'Vui lòng xác nhận mật khẩu.';
  } else if (form.password !== form.confirmPassword) {
    errors.confirmPassword = 'Mật khẩu xác nhận không khớp.';
  }
  return errors;
}

function Register() {
  const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [touched, setTouched] = useState({});
  const [status, setStatus] = useState({ type: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const errors = validateForm(form);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function handleBlur(event) {
    setTouched((current) => ({ ...current, [event.target.name]: true }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setTouched({ name: true, email: true, password: true, confirmPassword: true });
    if (Object.keys(errors).length > 0) return;

    setStatus({ type: '', message: '' });
    setSubmitting(true);
    try {
      const result = await registerAccount({
        email: form.email,
        password: form.password,
        displayName: form.name || undefined
      });
      setStatus({ type: 'success', message: `Tạo tài khoản thành công cho ${result?.user?.email || form.email}.` });
      setForm({ name: '', email: '', password: '', confirmPassword: '' });
      setTouched({});
    } catch (error) {
      setStatus({ type: 'error', message: error.message || 'Đã có lỗi xảy ra.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="register-page">
      <div className="register-shell" role="main">
        <div className="register-bg-left" aria-hidden="true" />
        <div className="register-bg-right" aria-hidden="true" />

        <div className="register-brand">
          <div className="register-brand-logo">
            <img src="/logo.svg" alt="Ksquare logo" />
          </div>
          <h1 className="register-brand-title">KSQUARE</h1>
        </div>

        <div className="register-columns">
          <section className="register-promo">
            <div className="register-promo-card">
              <h2><span className="pink">Tham gia ngay,</span> <br /><span className="black">sống trong âm nhạc</span></h2>
              <p>Khám phá hàng triệu bài hát và playlist dành riêng cho bạn.</p>
            </div>

            <div className="register-images">
              <div className="register-image">
                <img src="/signup.jpg" alt="Music artwork" />
              </div>
            </div>
          </section>

          <section className="register-form-panel" aria-labelledby="register-panel-title">
            <div className="register-form-card">
              <div className="register-form-heading">
                <h2 id="register-panel-title">Đăng Ký</h2>
                <p>Tạo tài khoản để bắt đầu hành trình âm nhạc.</p>
              </div>

              <form className="register-form" onSubmit={handleSubmit} noValidate>
                <div className="reg-form-group">
                  <label htmlFor="reg-name" className="reg-sr-only">Họ và tên</label>
                  <div className="reg-input-row">
                    <span className="reg-input-icon"><img src="/user.svg" alt="" /></span>
                    <input
                      id="reg-name"
                      name="name"
                      type="text"
                      placeholder="Họ và tên"
                      autoComplete="name"
                      value={form.name}
                      onChange={updateField}
                      onBlur={handleBlur}
                    />
                  </div>
                  {touched.name && errors.name && <p className="reg-field-error">{errors.name}</p>}
                </div>

                <div className="reg-form-group">
                  <label htmlFor="reg-email" className="reg-sr-only">Email</label>
                  <div className="reg-input-row">
                    <span className="reg-input-icon"><img src="/mail.svg" alt="" /></span>
                    <input
                      id="reg-email"
                      name="email"
                      type="email"
                      placeholder="Email"
                      autoComplete="email"
                      value={form.email}
                      onChange={updateField}
                      onBlur={handleBlur}
                    />
                  </div>
                  {touched.email && errors.email && <p className="reg-field-error">{errors.email}</p>}
                </div>

                <div className="reg-form-group">
                  <label htmlFor="reg-password" className="reg-sr-only">Mật khẩu</label>
                  <div className="reg-input-row">
                    <span className="reg-input-icon"><img src="/lock.svg" alt="" /></span>
                    <input
                      id="reg-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Mật khẩu"
                      autoComplete="new-password"
                      value={form.password}
                      onChange={updateField}
                      onBlur={handleBlur}
                    />
                    <button type="button" className="reg-eye" onClick={() => setShowPassword((s) => !s)} aria-label="Toggle password visibility">
                      <img src={showPassword ? '/eye-key-look-password.svg' : '/eye-off.svg'} alt="toggle" />
                    </button>
                  </div>
                  {touched.password && errors.password && <p className="reg-field-error">{errors.password}</p>}
                </div>

                <div className="reg-form-group">
                  <label htmlFor="reg-confirmPassword" className="reg-sr-only">Xác nhận mật khẩu</label>
                  <div className="reg-input-row">
                    <span className="reg-input-icon"><img src="/lock.svg" alt="" /></span>
                    <input
                      id="reg-confirmPassword"
                      name="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      placeholder="Xác nhận mật khẩu"
                      autoComplete="new-password"
                      value={form.confirmPassword}
                      onChange={updateField}
                      onBlur={handleBlur}
                    />
                    <button type="button" className="reg-eye" onClick={() => setShowConfirmPassword((s) => !s)} aria-label="Toggle confirm visibility">
                      <img src={showConfirmPassword ? '/eye-key-look-password.svg' : '/eye-off.svg'} alt="toggle" />
                    </button>
                  </div>
                  {touched.confirmPassword && errors.confirmPassword && <p className="reg-field-error">{errors.confirmPassword}</p>}
                </div>

                {status.message && (
                  <p className={`register-status ${status.type}`} role="status">{status.message}</p>
                )}

                <button className="register-submit" type="submit" disabled={submitting}>
                  {submitting ? 'Đang đăng ký...' : 'Đăng Ký'}
                </button>

                <div className="register-divider">
                  <span>hoặc</span>
                </div>

                <p className="register-login-link">
                  Đã có tài khoản? <Link to="/login">Đăng nhập</Link>
                </p>
              </form>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

export default Register;
