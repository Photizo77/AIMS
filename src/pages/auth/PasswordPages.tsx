// src/pages/auth/PasswordPages.tsx
// ============================================================
// AIMS — "Forgot password" and "Set / reset password" screens.
// The reset link in the email lands on /reset-password?token=...
// (welcome=1 for a new account's first password).
// ============================================================

import { FormEvent, ReactNode, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { roleLanding } from '@/config/navigation';

function Card({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-login-surface-low px-4 py-10">
      <div className="w-full max-w-md bg-login-surface-lowest rounded-2xl shadow-lg p-8">
        <img src="/ardhi-logo-design.png" alt="ARDHI" className="h-14 w-auto mx-auto mb-6" />
        <h1 className="text-[22px] leading-7 font-bold text-login-on-surface text-center">{title}</h1>
        <p className="mt-2 mb-6 text-[14px] leading-5 text-login-secondary text-center">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}

const inputClass =
  'w-full h-12 px-4 rounded-xl bg-login-surface-low text-login-on-surface text-[14px] shadow-inner focus:outline-none focus:ring-2 focus:ring-login-primary disabled:opacity-60';
const buttonClass =
  'w-full h-12 rounded-xl bg-login-primary text-white font-semibold text-[14px] hover:opacity-90 transition disabled:opacity-60';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await apiRequest('/auth/forgot-password', { method: 'POST', body: { email: email.trim() } });
    setBusy(false);
    if (res.ok) setDone(true);
    else setError(res.status === 429 ? 'Too many requests. Try again in a few minutes.' : res.error);
  };

  if (done) {
    return (
      <Card title="Check your email" subtitle="If that address has an AIMS account, we sent a link to reset the password. It expires in 1 hour.">
        <Link to="/login" className="block text-center text-[14px] font-semibold text-login-primary hover:underline">
          Back to sign in
        </Link>
      </Card>
    );
  }

  return (
    <Card title="Forgot your password?" subtitle="Enter your work email and we will send you a reset link.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label htmlFor="forgotEmail" className="sr-only">Work email</label>
        <input
          id="forgotEmail"
          type="email"
          required
          autoComplete="username"
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@ardhi.org.ug"
          className={inputClass}
        />
        {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? 'Sending…' : 'Send reset link'}
        </button>
        <Link to="/login" className="text-center text-[13px] font-semibold text-login-primary hover:underline">
          Back to sign in
        </Link>
      </form>
    </Card>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const welcome = params.get('welcome') === '1';
  const navigate = useNavigate();
  const { login } = useAuth();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Use at least 10 characters, with letters and numbers.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    const res = await apiRequest<{ user: { email: string } }>('/auth/reset-password', {
      method: 'POST',
      body: { token, password },
    });
    if (!res.ok) {
      setBusy(false);
      setError(res.error || 'This link is invalid or has expired.');
      return;
    }
    // Sign in with the new password so the app sets up the session as usual.
    const outcome = await login(res.data.user.email, password);
    setBusy(false);
    navigate(outcome.user ? roleLanding(outcome.user.role) : '/login', { replace: true });
  };

  if (!token) {
    return (
      <Card title="Link not valid" subtitle="This page needs the link from your email. Request a new one if it has expired.">
        <Link to="/forgot-password" className="block text-center text-[14px] font-semibold text-login-primary hover:underline">
          Request a new link
        </Link>
      </Card>
    );
  }

  return (
    <Card
      title={welcome ? 'Set your password' : 'Choose a new password'}
      subtitle={welcome ? 'Welcome to AIMS. Choose a password to finish setting up your account.' : 'Your other sessions will be signed out.'}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label htmlFor="newPassword" className="sr-only">New password</label>
        <input
          id="newPassword"
          type="password"
          required
          autoComplete="new-password"
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="New password (10+ characters, letters and numbers)"
          className={inputClass}
        />
        <label htmlFor="confirmPassword" className="sr-only">Confirm password</label>
        <input
          id="confirmPassword"
          type="password"
          required
          autoComplete="new-password"
          value={confirm}
          disabled={busy}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Confirm password"
          className={inputClass}
        />
        {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? 'Saving…' : welcome ? 'Set password and sign in' : 'Save and sign in'}
        </button>
      </form>
    </Card>
  );
}
