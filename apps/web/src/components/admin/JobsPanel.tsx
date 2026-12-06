'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/fetcher';
import { badgeClass, fmtDate } from './format';

interface JobRow {
  id: string;
  type: string;
  status: string;
  progress: string;
  result: unknown;
  lastError: string | null;
  createdAt: string;
}

function summarize(result: unknown): string {
  if (result === null || result === undefined) return '';
  if (typeof result !== 'object') return String(result);
  return Object.entries(result as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
    .join(' · ')
    .slice(0, 260);
}

/** Buttons that queue background jobs, and a live table of recent jobs (refreshes every 3 seconds). */
export function JobsPanel({ buttons }: { buttons: Array<{ type: string; label: string; hint: string; url?: string; body?: Record<string, unknown>; disabled?: string }> }) {
  const router = useRouter();
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [workerLastSeen, setWorkerLastSeen] = useState<string | null>(null);
  const [research, setResearch] = useState<{ waiting: number; running: string[] }>({ waiting: 0, running: [] });
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api<{ jobs: JobRow[]; workerLastSeen: string | null; research: { waiting: number; running: string[] } }>('/api/admin/jobs');
      setResearch(data.research ?? { waiting: 0, running: [] });
      setJobs((prev) => {
        // When a job finishes, refresh the page so the numbers around this panel update.
        if (prev.some((p) => p.status !== 'done' && data.jobs.find((j) => j.id === p.id)?.status === 'done')) router.refresh();
        return data.jobs;
      });
      setWorkerLastSeen(data.workerLastSeen);
    } catch {
      /* keep the last list */
    }
  }, [router]);

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);

  async function start(b: { type: string; url?: string; body?: Record<string, unknown> }) {
    setBusy(b.type);
    setError('');
    setNotice('');
    try {
      const res = await api<{ message?: string }>(b.url ?? '/api/admin/jobs', { body: b.body ?? { type: b.type } });
      setNotice(res.message ?? '');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the job');
    } finally {
      setBusy('');
    }
  }

  const waiting = jobs.some((j) => j.status === 'pending' && Date.now() - new Date(j.createdAt).getTime() > 20_000);
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {buttons.map((b) => (
          <div key={b.type}>
            <button type="button" className="btn-gold btn-sm" disabled={!!busy || !!b.disabled} title={b.disabled} onClick={() => start(b)}>
              {busy === b.type ? 'Starting…' : b.label}
            </button>
            <p className="mt-1 max-w-xs text-xs text-bone-dim">{b.disabled ?? b.hint}</p>
          </div>
        ))}
      </div>
      {error && <p className="mt-3 text-sm text-bad">{error}</p>}
      {notice && !error && <p className="mt-3 text-sm text-ok">{notice}</p>}
      {(research.waiting > 0 || research.running.length > 0) && (
        <div className="mt-4 border border-gold/40 p-3 text-sm">
          <p className="font-bold text-gold">
            Research in progress: {research.running.length} running, {research.waiting} waiting
          </p>
          {research.running.map((r, i) => (
            <p key={i} className="mt-1 text-bone-muted">
              {r}
            </p>
          ))}
        </div>
      )}
      {waiting && <p className="mt-3 text-sm text-bad">A job has been waiting for more than 20 seconds. Is the worker running? (npm run dev:worker)</p>}
      <p className="mt-4 text-xs text-bone-dim">Worker last active: {workerLastSeen ? fmtDate(workerLastSeen) : 'not yet seen'}</p>
      {jobs.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Status</th>
                <th>Started</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="whitespace-nowrap">{j.type}</td>
                  <td>
                    <span className={badgeClass(j.status)}>{j.status}</span>
                  </td>
                  <td className="whitespace-nowrap">{fmtDate(j.createdAt)}</td>
                  <td className="text-bone-muted">{j.status === 'failed' ? <span className="text-bad">{j.lastError}</span> : j.progress || summarize(j.result)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
