import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api';
import { homeFor, useAuth } from '../auth';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [error, setError] = useState('');

  function set(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!form.email.trim()) {
      setError('Enter your email address.');
      return;
    }
    if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password) || form.password.length < 8) {
      setError('Use at least 8 characters, with a letter and a number.');
      return;
    }
    setError('');
    try {
      const user = await register({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        password: form.password,
      });
      navigate(homeFor(user.role), { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not create the account');
    }
  }

  return (
    <div className="auth-screen">
      <form className="auth-card" onSubmit={onSubmit}>
        <p className="kicker">Alder</p>
        <h1>Create an account</h1>
        <p className="lede">This always creates a customer. Staff and admin accounts are added from the studio desk.</p>
        {error ? <p role="alert">{error}</p> : null}
        <label className="field">
          <span>First name</span>
          <input value={form.firstName} onChange={(event) => set('firstName', event.target.value)} />
        </label>
        <label className="field">
          <span>Last name</span>
          <input value={form.lastName} onChange={(event) => set('lastName', event.target.value)} />
        </label>
        <label className="field">
          <span>Email</span>
          <input type="email" value={form.email} onChange={(event) => set('email', event.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" value={form.password} onChange={(event) => set('password', event.target.value)} />
        </label>
        <button className="btn primary" type="submit">
          Create account
        </button>
        <Link to="/login">Already have an account</Link>
      </form>
    </div>
  );
}
