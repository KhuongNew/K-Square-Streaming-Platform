import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { login } from '../services/authApi';
import useAuthStore from '../store/authStore';
import '../assets/css/Login.css';

function Login() {
  const navigate = useNavigate();
  const setSession = useAuthStore((state) => state.setSession);
  const [form, setForm] = useState({ email: '', password: '', rememberMe: false });
  const [status, setStatus] = useState({ type: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  function updateField(event) {
    const { name, type, value, checked } = event.target;
    setForm((current) => ({
      ...current,
      [name]: type === 'checkbox' ? checked : value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setStatus({ type: '', message: '' });

    try {
      const session = await login({
        email: form.email,
        password: form.password,
      });
      setSession(session);
      setStatus({ type: 'success', message: 'Đăng nhập thành công.' });

      const userRole = session?.user?.role || session?.role;
      const userRoles = session?.user?.roles || [];

      if (userRole === 'ADMIN' || userRoles.includes('ADMIN')) {
        navigate('/admin/media');
      } else {
        navigate('/');
      }
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.code === 'EMAIL_NOT_VERIFIED'
          ? 'Email chưa được xác nhận. Vui lòng mở trang đăng ký và nhập OTP đã gửi tới email.'
          : error.message || 'Đăng nhập thất bại.'
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-shell" role="main">
        <div className="login-bg-left" aria-hidden="true" />
        <div className="login-bg-right" aria-hidden="true" />

        <div className="login-brand">
          <div className="login-brand-logo">
            <img src="/logo.svg" alt="Ksquare logo" />
          </div>
          <h1 className="login-brand-title">KSQUARE</h1>
        </div>

        <div className="login-columns">
          <section className="login-promo">
            <div className="login-promo-card">
              <h2><span className="pink">Feel the music,</span> <br /><span className="black">live the moment</span></h2>
              <p>Khám phá thư viện bài hát và playlist dành riêng cho bạn.</p>
            </div>

            <div className="login-images">
              <div className="login-image login-image-small">
                <img src="/login0.jpg" alt="Music artwork" />
              </div>
            </div>
          </section>

          <section className="login-form-panel" aria-labelledby="login-panel-title">
            <div className="login-form-card">
              <div className="login-form-heading">
                <h2 id="login-panel-title">Đăng nhập</h2>
                <p>Chào mừng bạn quay trở lại.</p>
              </div>

              <form className="login-form" onSubmit={handleSubmit} noValidate>
                <div className="form-group">
                  <label htmlFor="email" className="sr-only">Email</label>
                  <div className="input-row">
                    <span className="input-icon"><img src="/mail.svg" alt="" /></span>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      placeholder="Email"
                      autoComplete="email"
                      value={form.email}
                      onChange={updateField}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="password" className="sr-only">Mật khẩu</label>
                  <div className="input-row">
                    <span className="input-icon"><img src="/lock.svg" alt="" /></span>
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Mật khẩu"
                      autoComplete="current-password"
                      value={form.password}
                      onChange={updateField}
                    />
                    <button type="button" className="eye" onClick={() => setShowPassword((value) => !value)} aria-label="Ẩn hiện mật khẩu">
                      <img src={showPassword ? '/eye-key-look-password.svg' : '/eye-off.svg'} alt="" />
                    </button>
                  </div>
                </div>

                <div className="login-row">
                  <label className="checkbox-label">
                    <input
                      name="rememberMe"
                      type="checkbox"
                      checked={form.rememberMe}
                      onChange={updateField}
                    />
                    Ghi nhớ đăng nhập
                  </label>
                  <Link className="login-forgot" to="/forgot-password">Quên mật khẩu?</Link>
                </div>

                {status.message && (
                  <p className={`login-status ${status.type}`} role="status">{status.message}</p>
                )}

                <button
                  className="login-submit"
                  type="submit"
                  disabled={submitting || !form.email.trim() || !form.password}
                >
                  {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
                </button>

                <div className="login-divider">
                  <span>hoặc</span>
                </div>

                <p className="login-register">
                  Chưa có tài khoản? <Link to="/register">Đăng ký ngay</Link>
                </p>
              </form>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

export default Login;
