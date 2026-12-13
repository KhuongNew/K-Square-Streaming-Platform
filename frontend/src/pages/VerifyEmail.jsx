import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { verifyEmail } from '../services/authApi';
import '../assets/css/Register.css';

function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = useMemo(() => searchParams.get('token') || '', [searchParams]);
  const [status, setStatus] = useState({ type: 'loading', message: 'Đang xác nhận email...' });

  useEffect(() => {
    let cancelled = false;

    async function confirmEmail() {
      if (!token) {
        setStatus({
          type: 'error',
          message: 'Liên kết xác nhận không hợp lệ hoặc thiếu token.'
        });
        return;
      }

      try {
        const result = await verifyEmail(token);
        if (!cancelled) {
          setStatus({
            type: 'success',
            message: result?.message || 'Email đã được xác nhận. Bạn có thể đăng nhập.'
          });
        }
      } catch (error) {
        if (!cancelled) {
          setStatus({
            type: 'error',
            message: error.message || 'Không xác nhận được email.'
          });
        }
      }
    }

    confirmEmail();
    return () => {
      cancelled = true;
    };
  }, [token]);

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

        <section className="register-form-panel verify-email-panel" aria-labelledby="verify-email-title">
          <div className="register-form-card">
            <div className="register-form-heading">
              <h2 id="verify-email-title">Xác nhận email</h2>
              <p>{status.type === 'loading' ? 'Vui lòng chờ trong giây lát.' : 'Hoàn tất bước bảo mật tài khoản.'}</p>
            </div>

            <p className={`register-status ${status.type === 'success' ? 'success' : status.type === 'error' ? 'error' : ''}`} role="status">
              {status.message}
            </p>

            <div className="register-secondary-actions">
              <Link className="register-text-button" to="/login">Đăng nhập</Link>
              <Link className="register-text-button" to="/register">Đăng ký lại</Link>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

export default VerifyEmail;
