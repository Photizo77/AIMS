// src/pages/auth/PasswordPages.tsx
// ============================================================
// AIMS — account activation, "Forgot password" and "Set / reset password".
// New accounts: the invitation email has a 6-digit code (72 hours) that is
// entered on /activate; the server then emails a 30-minute link to
// /reset-password?token=...&welcome=1. After setting a password the person
// signs in again on /login.
// ============================================================

import { FormEvent, ReactNode, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest } from '@/lib/api';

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
      <Card title="Check your email" subtitle="If that address has an AIMS account, we sent a link to reset the password. It expires in 30 minutes.">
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

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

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
    const res = await apiRequest('/auth/reset-password', { method: 'POST', body: { token, password } });
    setBusy(false);
    if (!res.ok) {
      if (res.status === 401) { setExpired(true); return; }
      setError(res.error || 'Could not save the password. Try again.');
      return;
    }
    // No automatic sign-in: the person signs in again with the new password.
    navigate('/login?passwordSet=1', { replace: true });
  };

  if (expired) {
    return (
      <Card
        title="This link has expired"
        subtitle={welcome
          ? 'Set-password links last 30 minutes and work once. Enter your activation code again (it is valid for 72 hours) and we will email you a new link.'
          : 'Reset links last 30 minutes and work once. Request a new one below.'}
      >
        <div className="flex flex-col gap-3">
          {welcome && (
            <Link to="/activate" className={buttonClass + ' flex items-center justify-center'}>Enter my activation code again</Link>
          )}
          <Link
            to="/forgot-password"
            className={welcome
              ? 'block text-center text-[14px] font-semibold text-login-primary hover:underline'
              : buttonClass + ' flex items-center justify-center'}
          >
            {welcome ? 'Or email me a password reset link' : 'Email me a new reset link'}
          </Link>
        </div>
      </Card>
    );
  }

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
          {busy ? 'Saving…' : welcome ? 'Set password' : 'Save new password'}
        </button>
      </form>
    </Card>
  );
}

/** Step 1 for a new account: confirm the work email with the 6-digit code from the invitation. */
export function ActivateAccount() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Enter the 6-digit code from your invitation email.');
      return;
    }
    setBusy(true);
    const res = await apiRequest<{ message?: string }>('/auth/activate', { method: 'POST', body: { email: email.trim(), code: digits } });
    setBusy(false);
    if (!res.ok) {
      setError(res.status === 429 ? 'Too many attempts. Try again in a few minutes.' : res.error);
      return;
    }
    setDone(res.data?.message ?? 'Your email is confirmed. Check your inbox for a link to set your password. It is valid for 30 minutes.');
  };

  if (done) {
    return (
      <Card title="Check your email" subtitle={done}>
        <Link to="/login" className="block text-center text-[14px] font-semibold text-login-primary hover:underline">
          Back to sign in
        </Link>
      </Card>
    );
  }

  return (
    <Card title="Activate your account" subtitle="Enter your work email and the 6-digit code from your invitation email. The code is valid for 72 hours.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label htmlFor="activateEmail" className="sr-only">Work email</label>
        <input
          id="activateEmail"
          type="email"
          required
          autoComplete="username"
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@ardhi.org.ug"
          className={inputClass}
        />
        <label htmlFor="activateCode" className="sr-only">Activation code</label>
        <input
          id="activateCode"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          value={code}
          disabled={busy}
          onChange={(e) => setCode(e.target.value)}
          placeholder="6-digit code"
          className={inputClass + ' text-center tracking-[0.4em] font-mono text-[18px]'}
        />
        {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? 'Checking…' : 'Activate'}
        </button>
        <Link to="/login" className="text-center text-[13px] font-semibold text-login-primary hover:underline">
          Back to sign in
        </Link>
      </form>
    </Card>
  );
}
