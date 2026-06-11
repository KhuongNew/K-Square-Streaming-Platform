import { useState } from 'react';
import { Link } from 'react-router-dom';

import { registerAccount } from '../services/authApi';

function Register() {
  const [form, setForm] = useState({ email: '', password: '', displayName: '' });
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
      const result = await registerAccount({
        email: form.email,
        password: form.password,
        displayName: form.displayName || undefined
      });
      setStatus({
        type: 'success',
        message: `Account created for ${result.user.email}. You can now log in.`
      });
      setForm({ email: '', password: '', displayName: '' });
    } catch (error) {
      setStatus({ type: 'error', message: error.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page form-page">
      <section className="form-panel" aria-labelledby="register-title">
        <p className="eyebrow">New account</p>
        <h1 id="register-title">Register</h1>
        <form onSubmit={handleSubmit}>
          <label>
            Display name
            <input
              name="displayName"
              type="text"
              autoComplete="name"
              value={form.displayName}
              onChange={updateField}
            />
          </label>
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
              autoComplete="new-password"
              minLength="8"
              value={form.password}
              onChange={updateField}
              required
            />
          </label>
          {status.message && (
            <p className={`form-status ${status.type}`} role="status">{status.message}</p>
          )}
          <button className="button button-primary button-full" type="submit" disabled={submitting}>
            {submitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>
        <p className="form-footnote">Already registered? <Link to="/login">Log in</Link>.</p>
      </section>
    </div>
  );
}

export default Register;
