'use client';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

export default function LogoutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn-outline btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api('/api/portal/logout', { method: 'POST' }).catch(() => {});
        window.location.href = '/portal/login';
      }}
    >
      Log out
    </button>
  );
}
