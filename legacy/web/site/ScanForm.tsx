'use client';

import { PLANS } from '@velox/core/config/pricing';
import { useRouter } from 'next/navigation';
import Script from 'next/script';
import { useEffect, useId, useRef, useState } from 'react';

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
  }
}

interface Props {
  /** Prefills the "service type" field (niche landing pages). */
  defaultNiche?: string;
  /** 'row' = inline on wide screens (hero); 'stack' = always stacked. */
  layout?: 'row' | 'stack';
  showWebsite?: boolean;
}

export function ScanForm({ defaultNiche = '', layout = 'row', showWebsite = false }: Props) {
  const router = useRouter();
  const uid = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const widgetEl = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  // Render the Turnstile widget explicitly once its script is available.
  useEffect(() => {
    if (!SITE_KEY) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (cancelled || widgetId.current || !window.turnstile || !widgetEl.current) return;
      widgetId.current = window.turnstile.render(widgetEl.current, {
        sitekey: SITE_KEY,
        theme: 'dark',
        callback: (t: string) => setToken(t),
        'expired-callback': () => setToken(''),
        'error-callback': () => setToken(''),
      });
      clearInterval(timer);
    }, 250);
    return () => {
      cancelled = true;
      clearInterval(timer);
      if (widgetId.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetId.current);
        } catch {
          /* already gone */
        }
        widgetId.current = null;
      }
    };
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const form = new FormData(e.currentTarget);
    const payload = {
      businessName: String(form.get('businessName') ?? '').trim(),
      city: String(form.get('city') ?? '').trim(),
      niche: String(form.get('niche') ?? '').trim(),
      website: String(form.get('website') ?? '').trim() || undefined,
      turnstileToken: token || undefined,
    };
    if (SITE_KEY && !token) {
      setError('Please complete the quick security check below, then try again.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = (await res.json().catch(() => ({}))) as { scanId?: string; error?: string };
      if (!res.ok || !data.scanId) throw new Error(data.error ?? 'We could not start the scan. Please try again.');
      router.push(`/scan/${data.scanId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We could not start the scan. Please try again.');
      setBusy(false);
      if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
      setToken('');
    }
  }

  const grid = layout === 'row' ? 'grid gap-3 lg:grid-cols-[1.2fr_1fr_1fr_auto] lg:items-end' : 'grid gap-3';

  return (
    <form onSubmit={onSubmit} className="w-full" noValidate={false}>
      {SITE_KEY && <Script id="cf-turnstile" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" />}
      <div className={grid}>
        <div>
          <label className="label" htmlFor={`${uid}-name`}>Business name</label>
          <input id={`${uid}-name`} name="businessName" className="input" placeholder="e.g. Riverside Dental" required minLength={2} maxLength={120} autoComplete="organization" />
        </div>
        <div>
          <label className="label" htmlFor={`${uid}-city`}>City</label>
          <input id={`${uid}-city`} name="city" className="input" placeholder="e.g. Manchester" required minLength={2} maxLength={80} autoComplete="address-level2" />
        </div>
        <div>
          <label className="label" htmlFor={`${uid}-niche`}>Service type</label>
          <input id={`${uid}-niche`} name="niche" className="input" placeholder="e.g. dentist" defaultValue={defaultNiche} required minLength={2} maxLength={60} />
        </div>
        {showWebsite && (
          <div className={layout === 'row' ? 'lg:col-span-3' : ''}>
            <label className="label" htmlFor={`${uid}-web`}>Website (optional)</label>
            <input id={`${uid}-web`} name="website" className="input" placeholder="yourbusiness.com" maxLength={200} inputMode="url" autoComplete="url" />
          </div>
        )}
        <button type="submit" className="btn-gold h-[50px] whitespace-nowrap" disabled={busy}>
          {busy ? 'Starting…' : PLANS.free.cta}
        </button>
      </div>
      {SITE_KEY && <div ref={widgetEl} className="mt-4" />}
      {error && (
        <p role="alert" className="mt-3 border border-bad px-4 py-3 text-sm text-bad">
          {error}
        </p>
      )}
      <p className="mt-3 text-sm text-bone-dim">Free. Takes 30 seconds. No card needed.</p>
    </form>
  );
}
