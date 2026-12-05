'use client';

import { ENGINE_LABELS } from '@velox/core/config';
import { PLANS } from '@velox/core/config/pricing';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckoutButton } from './CheckoutButton';
import { CAL_URL } from './content';
import { ScoreGauge } from './ScoreGauge';

interface ScanView {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  progress: { done: number; total: number; message: string };
  error: string | null;
  business: { name: string; city: string; niche: string } | null;
  engineIds: string[];
  queryCount: number;
  unlocked: boolean;
  score?: number;
  mentions?: number;
  total?: number;
  competitors?: Array<{ name: string; mentions: number }>;
  example?: { engine: string; query: string; answer: string } | null;
  engines?: Array<{ engine: string; mentions: number; total: number; failed: boolean }>;
  queries?: string[];
  results?: Array<{ engine: string; query: string; targetMentioned: boolean; targetRank: number | null; recommended: string[] }>;
}

const label = (id: string) => (ENGINE_LABELS as Record<string, string>)[id] ?? id;

function Progress({ scan }: { scan: ScanView }) {
  const { done, total } = scan.progress;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const engines = scan.engineIds.length ? scan.engineIds : ['chatgpt', 'gemini', 'claude', 'perplexity', 'grok'];
  // Rotate the highlighted engine so the page feels alive between polls.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1400);
    return () => clearInterval(t);
  }, []);
  const current = engines[tick % engines.length];
  return (
    <div className="card mx-auto max-w-2xl text-center" aria-live="polite">
      <p className="eyebrow mb-4">{scan.status === 'queued' ? 'Starting your scan' : 'Scanning'}</p>
      <h1 className="text-2xl sm:text-3xl">Asking {label(current)}…</h1>
      <p className="mt-3 text-sm text-bone-muted">
        {scan.business ? `We are asking AI tools about a ${scan.business.niche} in ${scan.business.city}.` : 'We are asking AI tools your customers’ questions.'} This usually takes 30–60 seconds.
      </p>
      <div className="mt-8 h-2 bg-ink-600" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Scan progress">
        <div className="h-2 bg-gold transition-all duration-700" style={{ width: `${Math.max(pct, 4)}%` }} />
      </div>
      <p className="mt-3 text-xs text-bone-dim">{total ? `${done} of ${total} AI answers collected` : 'Waiting in the queue…'}</p>
      <ul className="mt-6 flex flex-wrap justify-center gap-2">
        {engines.map((e) => (
          <li key={e} className={e === current ? 'badge-gold' : 'badge'}>
            {label(e)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function EmailGate({ scanId, onUnlocked }: { scanId: string; onUnlocked: (scan: ScanView, email: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const email = String(form.get('email') ?? '').trim();
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/scan/${scanId}/unlock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, email }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not send the report. Please try again.');
      onUnlocked(data as ScanView, email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the report. Please try again.');
      setBusy(false);
    }
  }
  return (
    <section className="card-gold" aria-labelledby="gate-title">
      <h2 id="gate-title" className="text-2xl">Get the full report emailed to you</h2>
      <p className="mt-2 text-sm text-bone-muted">Every question we asked, which AI tools mention you, and the full list of businesses recommended instead. Sent as a PDF.</p>
      <form onSubmit={submit} className="mt-6 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="gate-name">Your name</label>
          <input id="gate-name" name="name" className="input" required minLength={2} maxLength={80} autoComplete="name" />
        </div>
        <div>
          <label className="label" htmlFor="gate-email">Email</label>
          <input id="gate-email" name="email" type="email" className="input" required maxLength={160} autoComplete="email" />
        </div>
        <button type="submit" className="btn-gold h-[50px]" disabled={busy}>
          {busy ? 'Sending…' : 'Send my report'}
        </button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
      <p className="mt-3 text-xs text-bone-dim">
        We email you the report and may follow up about it. See our <Link href="/privacy" className="underline">privacy policy</Link>.
      </p>
    </section>
  );
}

function Results({ scan, setScan }: { scan: ScanView; setScan: (s: ScanView) => void }) {
  const [email, setEmail] = useState('');
  const score = scan.score ?? 0;
  const competitors = scan.competitors ?? [];
  const name = scan.business?.name ?? 'Your business';
  const verdict =
    score === 0
      ? `AI tools did not mention ${name} in any answer.`
      : score < 25
        ? `AI tools rarely mention ${name}.`
        : score < 60
          ? `AI tools mention ${name} some of the time.`
          : `AI tools mention ${name} in most answers.`;

  return (
    <div className="space-y-6">
      <header>
        <p className="eyebrow mb-3">AI visibility scan</p>
        <h1 className="text-3xl sm:text-4xl">{name}</h1>
        {scan.business && <p className="mt-2 text-bone-muted">{scan.business.niche} in {scan.business.city}</p>}
      </header>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <section className="card flex flex-col items-center justify-center text-center">
          <ScoreGauge score={score} />
          <p className="mt-5 text-lg font-bold">Mentioned in {scan.mentions ?? 0} of {scan.total ?? 0} AI answers</p>
          <p className="mt-2 text-sm text-bone-muted">{verdict}</p>
        </section>

        <section className="card">
          <h2 className="text-xl">{scan.unlocked ? 'Businesses AI recommends instead' : 'Top 3 competitors AI recommends instead'}</h2>
          {competitors.length ? (
            <ol className="mt-5 space-y-4">
              {competitors.map((c, i) => (
                <li key={c.name}>
                  <div className="mb-1.5 flex justify-between gap-4 text-sm">
                    <span className="font-semibold"><span className="mr-2 text-gold">{i + 1}.</span>{c.name}</span>
                    <span className="shrink-0 text-bone-muted">{c.mentions} {c.mentions === 1 ? 'mention' : 'mentions'}</span>
                  </div>
                  <div className="h-1.5 bg-ink-600" aria-hidden="true">
                    <div className="h-1.5 bg-gold" style={{ width: `${Math.min(100, (c.mentions / Math.max(1, competitors[0].mentions)) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-4 text-sm text-bone-muted">The AI answers did not name specific competing businesses for these questions.</p>
          )}
        </section>
      </div>

      {scan.engines && scan.engines.length > 0 && (
        <section className="card">
          <h2 className="text-xl">By AI tool</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {scan.engines.map((e) => (
              <li key={e.engine} className="border border-ink-600 p-4">
                <p className="text-sm font-bold">{label(e.engine)}</p>
                {e.failed ? (
                  <p className="mt-1 text-xs text-bone-dim">No answer this time</p>
                ) : (
                  <p className={`mt-1 text-sm ${e.mentions ? 'text-ok' : 'text-bad'}`}>
                    {e.mentions ? `Mentioned you in ${e.mentions} of ${e.total}` : `Not mentioned (0 of ${e.total})`}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {scan.example && (
        <section className="card">
          <h2 className="text-xl">An example answer</h2>
          <p className="mt-3 text-sm text-bone-muted">
            We asked {label(scan.example.engine)}: <span className="text-bone">&ldquo;{scan.example.query}&rdquo;</span>
          </p>
          <blockquote className="mt-4 whitespace-pre-wrap border-l-2 border-gold pl-4 text-sm leading-relaxed text-bone-muted">
            {scan.example.answer}
            {scan.example.answer.length >= 600 ? '…' : ''}
          </blockquote>
        </section>
      )}

      {!scan.unlocked ? (
        <EmailGate
          scanId={scan.id}
          onUnlocked={(s, e) => {
            setEmail(e);
            setScan(s);
          }}
        />
      ) : (
        <>
          <p className="border border-ok px-5 py-4 text-sm text-ok" role="status">
            Your full report is on its way to your inbox. The detail is also shown below.
          </p>

          {scan.results && scan.results.length > 0 && (
            <section className="card overflow-x-auto">
              <h2 className="mb-4 text-xl">Every answer we collected</h2>
              <table className="table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th>AI tool</th>
                    <th>You</th>
                    <th>Recommended</th>
                  </tr>
                </thead>
                <tbody>
                  {scan.results.map((r, i) => (
                    <tr key={i}>
                      <td className="max-w-[240px]">{r.query}</td>
                      <td className="whitespace-nowrap">{label(r.engine)}</td>
                      <td>{r.targetMentioned ? <span className="badge-ok">Mentioned{r.targetRank ? ` #${r.targetRank}` : ''}</span> : <span className="badge-bad">Missing</span>}</td>
                      <td className="text-bone-muted">{r.recommended.join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="card-gold grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center">
            <div>
              <p className="eyebrow mb-2">Next step</p>
              <h2 className="text-2xl">{PLANS.audit.name}: ${PLANS.audit.priceUsd} one-time</h2>
              <p className="mt-2 max-w-xl text-sm text-bone-muted">{PLANS.audit.features.join(' · ')}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
              <CheckoutButton plan="audit" label={PLANS.audit.cta} email={email || undefined} scanId={scan.id} className="btn-gold w-full" />
              {CAL_URL && (
                <a href={CAL_URL} target="_blank" rel="noopener noreferrer" className="btn-outline">
                  Book a walkthrough call
                </a>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export function ScanResult({ id }: { id: string }) {
  const [scan, setScan] = useState<ScanView | null>(null);
  const [fatal, setFatal] = useState('');
  const failures = useRef(0);

  const load = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`/api/scan/${id}`, { cache: 'no-store' });
      if (res.status === 404) {
        setFatal('We could not find this scan. It may have expired.');
        return false;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as ScanView;
      failures.current = 0;
      setScan(data);
      return data.status === 'queued' || data.status === 'running';
    } catch {
      failures.current++;
      if (failures.current >= 8) {
        setFatal('We lost the connection to the scanner. Please refresh the page.');
        return false;
      }
      return true;
    }
  }, [id]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const again = await load();
      if (!stopped && again) timer = setTimeout(tick, 2000);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [load]);

  if (fatal || scan?.status === 'failed') {
    return (
      <div className="card mx-auto max-w-2xl text-center" role="alert">
        <h1 className="text-2xl">The scan did not finish</h1>
        <p className="mt-3 text-bone-muted">{fatal || scan?.error || 'Something went wrong. Please try again in a few minutes.'}</p>
        <Link href="/scan" className="btn-gold mt-6">
          Run a new scan
        </Link>
      </div>
    );
  }
  if (!scan) {
    return (
      <div className="card mx-auto max-w-2xl text-center" aria-live="polite">
        <p className="eyebrow">Loading your scan…</p>
      </div>
    );
  }
  if (scan.status !== 'done') return <Progress scan={scan} />;
  return <Results scan={scan} setScan={setScan} />;
}
