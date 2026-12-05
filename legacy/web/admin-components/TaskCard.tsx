'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';
import { fmtDate } from './format';

export interface TaskView {
  id: string;
  title: string;
  description: string;
  howTo: string;
  category: string;
  status: string;
  recurring: boolean;
  dueDate: string | null;
  completedAt: string | null;
  proofUrl: string;
  notes: string;
  kit?: Array<{ label: string; where: string; content: string }>;
  clientDone?: boolean;
}

const STATUSES = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
  { value: 'blocked', label: 'Blocked' },
];

export function TaskCard({ task }: { task: TaskView }) {
  const router = useRouter();
  const [status, setStatus] = useState(task.status);
  const [proofUrl, setProofUrl] = useState(task.proofUrl);
  const [notes, setNotes] = useState(task.notes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = status !== task.status || proofUrl !== task.proofUrl || notes !== task.notes;
  const overdue = task.status !== 'done' && task.dueDate && new Date(task.dueDate) < new Date();

  async function save(next?: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/api/admin/tasks/${task.id}`, { method: 'PATCH', body: { status: next ?? status, proofUrl: proofUrl.trim(), notes } });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border border-ink-600 bg-ink-900 p-3">
      <p className="text-sm font-semibold leading-snug">{task.title}</p>
      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] uppercase tracking-wider text-bone-dim">
        <span>{task.category}</span>
        {task.recurring && <span className="text-gold">monthly</span>}
        {task.status === 'done' ? (
          <span className="text-ok">done {fmtDate(task.completedAt, false)}</span>
        ) : (
          <span className={overdue ? 'text-bad' : ''}>due {fmtDate(task.dueDate, false)}</span>
        )}
        {task.kit?.length ? <span className="text-ok">kit written</span> : null}
        {task.clientDone && <span className="text-ok">ticked by client</span>}
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-bone-muted">Details</summary>
        <div className="mt-2 space-y-3">
          {task.description && <p className="text-xs text-bone-muted">{task.description}</p>}
          {task.howTo && <p className="whitespace-pre-wrap border-l-2 border-gold pl-3 text-xs text-bone-muted">{task.howTo}</p>}
          {(task.kit ?? []).map((k) => (
            <details key={k.label} className="border border-ink-600 p-2">
              <summary className="cursor-pointer text-xs font-bold text-gold">Kit: {k.label}</summary>
              <p className="mt-2 text-xs text-bone-dim">{k.where}</p>
              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-sans text-xs text-bone-muted">{k.content}</pre>
            </details>
          ))}
          <div>
            <label className="label" htmlFor={`proof-${task.id}`}>
              Proof link
            </label>
            <input id={`proof-${task.id}`} className="input !px-2 !py-1.5 text-sm" type="url" placeholder="https://…" value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor={`notes-${task.id}`}>
              Notes
            </label>
            <textarea id={`notes-${task.id}`} className="textarea !min-h-[70px] !px-2 !py-1.5 text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      </details>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="Task status"
          className="border border-ink-500 bg-ink-800 px-2 py-1 text-xs text-bone focus:border-gold focus:outline-none"
          value={status}
          disabled={busy}
          onChange={(e) => {
            setStatus(e.target.value);
            save(e.target.value);
          }}
        >
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        {dirty && (
          <button type="button" className="btn-gold btn-sm" disabled={busy} onClick={() => save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        )}
        {task.proofUrl && (
          <a href={task.proofUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-gold hover:underline">
            Proof
          </a>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-bad">{error}</p>}
    </div>
  );
}
