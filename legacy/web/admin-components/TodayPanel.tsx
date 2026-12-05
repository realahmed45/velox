'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/fetcher';
import { badgeClass, fmtDate } from './format';

interface JobRow {
  id: string;
  type: string;
  status: string;
  progress: string;
  result: unknown;
  lastError: string | null;
  attempts: number;
  campaignId: string | null;
  createdAt: string;
  finishedAt: string | null;
}

const STEPS = [
  { type: 'leads.find', label: '1. Find leads', hint: 'Google Places search + website email crawl' },
  { type: 'scan.city', label: '2. Scan leads', hint: 'One city-level AI scan, then qualify every new business' },
  { type: 'outreach.queue', label: '3. Start sending', hint: 'Write + schedule emails for qualified prospects' },
] as const;

function summarize(result: unknown): string {
  if (result === null || result === undefined) return '';
  if (typeof result !== 'object') return String(result);
  return Object.entries(result as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
    .join(' · ')
    .slice(0, 240);
}

export function TodayPanel({ campaigns }: { campaigns: Array<{ id: string; name: string; niche: string; city: string; active: boolean }> }) {
  const router = useRouter();
  const [campaignId, setCampaignId] = useState(campaigns.find((c) => c.active)?.id ?? campaigns[0]?.id ?? '');
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [workerLastSeen, setWorkerLastSeen] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const hadActive = useRef(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ jobs: JobRow[]; workerLastSeen: string | null }>('/api/admin/jobs?recent=1');
      setJobs(data.jobs);
      setWorkerLastSeen(data.workerLastSeen);
      const active = data.jobs.some((j) => j.status === 'pending' || j.status === 'running');
      if (hadActive.current && !active) router.refresh(); // a job just finished: refresh today's numbers
      hadActive.current = active;
    } catch {
      /* transient: keep the last list */
    }
  }, [router]);

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);

  async function start(type: string) {
    setBusy(type);
    setError('');
    try {
      await api('/api/admin/jobs', { body: { type, ...(type === 'test.echo' ? {} : { campaignId }) } });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the job');
    } finally {
      setBusy('');
    }
  }

  const isRunning = (type: string) => jobs.some((j) => j.type === type && j.campaignId === campaignId && (j.status === 'pending' || j.status === 'running'));
  const workerStale = !workerLastSeen || Date.now() - new Date(workerLastSeen).getTime() > 3 * 60_000;
  const nameOf = (id: string | null) => campaigns.find((c) => c.id === id)?.name ?? '';

  return (
    <div>
      {campaigns.length === 0 ? (
        <p className="text-sm text-bone-muted">
          No campaigns yet. Create one under <a className="text-gold underline" href="/admin/campaigns">Campaigns</a> to start.
        </p>
      ) : (
        <>
          <label className="label" htmlFor="today-campaign">
            Campaign
          </label>
          <select id="today-campaign" className="select mb-4 max-w-md" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.niche} in {c.city}
                {c.active ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
          <div className="grid gap-3 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.type}>
                <button type="button" className="btn-gold w-full" disabled={!campaignId || busy === s.type || isRunning(s.type)} onClick={() => start(s.type)}>
                  {isRunning(s.type) ? 'Running…' : s.label}
                </button>
                <p className="mt-1 text-xs text-bone-dim">{s.hint}</p>
              </div>
            ))}
          </div>
        </>
      )}
      {error && <p className="mt-3 text-sm text-bad">{error}</p>}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-bone-muted">Live jobs</h3>
        <div className="flex items-center gap-3">
          <span className={workerStale ? 'badge-bad' : 'badge-ok'}>{workerStale ? 'Worker not seen recently' : 'Worker online'}</span>
          <button type="button" className="btn-outline btn-sm" disabled={busy === 'test.echo'} onClick={() => start('test.echo')}>
            Run test job
          </button>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Job</th>
              <th>Status</th>
              <th>Progress / result</th>
              <th>Started</th>
            </tr>
          </thead>
          <tbody>
            {jobs.length === 0 && (
              <tr>
                <td colSpan={4} className="text-bone-dim">
                  No jobs yet.
                </td>
              </tr>
            )}
            {jobs.map((j) => (
              <tr key={j.id}>
                <td className="whitespace-nowrap font-semibold">
                  {j.type}
                  {j.campaignId && <span className="block text-xs font-normal text-bone-dim">{nameOf(j.campaignId)}</span>}
                </td>
                <td>
                  <span className={badgeClass(j.status)}>{j.status}</span>
                </td>
                <td className="min-w-[240px] text-xs text-bone-muted">
                  {j.status === 'running' || j.status === 'pending' ? j.progress || 'Waiting for the worker…' : summarize(j.result)}
                  {j.lastError && <span className="block text-bad">{j.lastError}</span>}
                </td>
                <td className="whitespace-nowrap text-xs text-bone-dim">{fmtDate(j.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
