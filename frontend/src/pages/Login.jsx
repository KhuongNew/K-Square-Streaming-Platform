import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { login } from '../services/authApi';
import useAuthStore from '../store/authStore';

function Login() {
  const navigate = useNavigate();
  const setSession = useAuthStore((state) => state.setSession);
  const [form, setForm] = useState({ email: '', password: '' });
  const [status, setStatus] = useState({ type: '', message: '' });
  const [submitting, setSubmitting] = useState(false);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setStatus({ type: '', message: '' });

    try {
      const session = await login(form);
      setSession(session);
      setStatus({ type: 'success', message: 'Logged in successfully.' });
      navigate('/media');
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page form-page">
      <section className="form-panel" aria-labelledby="login-title">
        <p className="eyebrow">Account access</p>
        <h1 id="login-title">Log in</h1>
        <form onSubmit={handleSubmit}>
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={updateField}
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              value={form.password}
              onChange={updateField}
              required
            />
          </label>
          <div className="login-help">
            <Link to="/forgot-password">Quên mật khẩu?</Link>
          </div>
          {status.message && (
            <p className={`form-status ${status.type}`} role="status">{status.message}</p>
          )}
          <button className="button button-primary button-full" type="submit" disabled={submitting}>
            {submitting ? 'Logging in...' : 'Log in'}
          </button>
        </form>
        <p className="form-footnote">New to K-Square? <Link to="/register">Create an account</Link>.</p>
      </section>
    </div>
  );
}

export default Login;
