'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

export function LoginForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setBusy(true);
        setError('');
        try {
          await api('/api/admin/login', { body: { email: String(fd.get('email') ?? ''), password: String(fd.get('password') ?? '') } });
          router.push('/admin');
          router.refresh();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Login failed');
          setBusy(false);
        }
      }}
    >
      <div>
        <label className="label" htmlFor="email">
          Email
        </label>
        <input id="email" name="email" type="email" className="input" autoComplete="username" required />
      </div>
      <div>
        <label className="label" htmlFor="password">
          Password
        </label>
        <input id="password" name="password" type="password" className="input" autoComplete="current-password" required />
      </div>
      {error && <p className="text-sm text-bad">{error}</p>}
      <button type="submit" className="btn-gold w-full" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
