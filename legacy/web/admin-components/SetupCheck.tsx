'use client';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

interface Check {
  group: string;
  label: string;
  status: 'ok' | 'fail' | 'warn';
  detail: string;
  fix?: string;
}

const BADGE = { ok: 'badge-ok', fail: 'badge-bad', warn: 'badge-warn' } as const;
const WORD = { ok: 'working', fail: 'not working', warn: 'check' } as const;

export function SetupCheck() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ checks: Check[] }>('/api/admin/setup', { method: 'POST', body: {} });
      setChecks(res.checks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The checks could not be run.');
    } finally {
      setBusy(false);
    }
  }

  const groups = checks ? [...new Set(checks.map((c) => c.group))] : [];
  const failed = checks?.filter((c) => c.status === 'fail').length ?? 0;
  const warned = checks?.filter((c) => c.status === 'warn').length ?? 0;

  return (
    <div>
      <div className="card mb-6 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-2xl text-sm text-bone-muted">
          Tests every connected service with one small real request: the database, the worker, each AI engine, Resend, Creem, Google Places and each Gmail account. It takes up to a minute, costs under one cent,
          and sends one test email to the admin address.
        </p>
        <button type="button" className="btn-gold" onClick={run} disabled={busy}>
          {busy ? 'Running checks…' : checks ? 'Run again' : 'Run all checks'}
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-6 border border-bad p-4 text-sm text-bad">
          {error}
        </p>
      )}

      {checks && (
        <p className={`mb-6 border p-4 text-sm ${failed ? 'border-bad text-bad' : warned ? 'border-warn text-warn' : 'border-ok text-ok'}`} role="status">
          {failed
            ? `${failed} ${failed === 1 ? 'thing is' : 'things are'} not working. Fix the red items below, then run again.`
            : warned
              ? `Nothing is broken. ${warned} ${warned === 1 ? 'item needs' : 'items need'} a look.`
              : 'Everything is connected and working.'}
        </p>
      )}

      {groups.map((group) => (
        <section key={group} className="card mb-6">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-[0.2em] text-gold">{group}</h2>
          <ul className="divide-y divide-ink-600">
            {checks!
              .filter((c) => c.group === group)
              .map((c) => (
                <li key={c.label} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{c.label}</p>
                    <p className="mt-1 break-words text-bone-muted">{c.detail}</p>
                    {c.fix && c.status !== 'ok' && <p className="mt-1 text-bone">Fix: {c.fix}</p>}
                  </div>
                  <span className={BADGE[c.status]}>{WORD[c.status]}</span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
