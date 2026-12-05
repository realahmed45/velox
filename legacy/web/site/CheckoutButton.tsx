'use client';

import type { PaidPlanId } from '@velox/core/config/pricing';
import { useState } from 'react';

/** Starts a Creem checkout: POST /api/checkout → { url } → redirect. */
export function CheckoutButton({
  plan,
  label,
  email,
  scanId,
  className = 'btn-gold w-full',
}: {
  plan: PaidPlanId;
  label: string;
  email?: string;
  scanId?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function go() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, ...(email ? { email } : {}), ...(scanId ? { scanId } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? 'Checkout is not available right now. Please contact us.');
      window.location.assign(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout is not available right now. Please contact us.');
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={go} disabled={busy} className={className}>
        {busy ? 'Opening checkout…' : label}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
