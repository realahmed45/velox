'use client';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

export default function LoginForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  if (message) {
    return (
      <div role="status">
        <p className="text-bone">{message}</p>
        <p className="mt-3 text-sm text-bone-dim">You can close this tab. The link opens your portal directly.</p>
      </div>
    );
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          const res = await api<{ message: string }>('/api/portal/login', { body: { email } });
          setMessage(res.message);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Something went wrong.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="label" htmlFor="portal-email">
        Email address
      </label>
      <input
        id="portal-email"
        className="input"
        type="email"
        required
        autoComplete="email"
        placeholder="you@yourbusiness.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {error ? <p className="mt-3 text-sm text-bad">{error}</p> : null}
      <button type="submit" className="btn-gold mt-5 w-full" disabled={busy}>
        {busy ? 'Sending…' : 'Email me a login link'}
      </button>
    </form>
  );
}
