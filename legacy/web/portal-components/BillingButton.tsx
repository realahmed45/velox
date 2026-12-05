'use client';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

export default function BillingButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div>
      <button
        type="button"
        className="btn-outline btn-sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            const { url } = await api<{ url: string }>('/api/portal/billing', { method: 'POST' });
            window.location.href = url;
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not open billing.');
            setBusy(false);
          }
        }}
      >
        {busy ? 'Opening…' : 'Manage billing'}
      </button>
      {error ? <p className="mt-2 text-xs text-bad">{error}</p> : null}
    </div>
  );
}
