'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

/** Read, edit and approve the first email. Nothing is sent from here: approving only lets it be queued. */
export function DraftEditor(props: { url: string; subject: string; body: string; footer: string; status: string; problems: string[]; canApprove: boolean; blockNote: string }) {
  const router = useRouter();
  const [subject, setSubject] = useState(props.subject);
  const [body, setBody] = useState(props.body);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const locked = props.status !== 'draft' && props.status !== 'approved' && props.status !== 'qualified';
  const words = body.split(/\s+/).filter(Boolean).length;

  async function run(action: string, send: Record<string, unknown> = {}) {
    setBusy(action);
    setError('');
    setNote('');
    try {
      const res = await api<{ problems?: string[] }>(props.url, { method: 'PATCH', body: { action, ...send } });
      setNote(action === 'approve' ? 'Approved. It will be queued by the Queue emails button, or by autopilot.' : action === 'save' ? 'Saved' : 'Done');
      if (res.problems?.length && action !== 'approve') setNote(`Saved. Check: it ${res.problems.join('; ')}.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="label" htmlFor="draft-subject">
          Subject
        </label>
        <input id="draft-subject" className="input" value={subject} disabled={locked} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="draft-body">
          Email ({words} words)
        </label>
        <textarea id="draft-body" className="textarea min-h-[300px] font-sans leading-relaxed" value={body} disabled={locked} onChange={(e) => setBody(e.target.value)} />
        <pre className="mt-2 whitespace-pre-wrap border-l-2 border-ink-500 pl-3 font-sans text-xs text-bone-dim">{props.footer.trim()}</pre>
        <p className="mt-1 text-xs text-bone-dim">The footer is added by the system to every email and cannot be removed.</p>
      </div>
      {props.problems.length > 0 && (
        <div className="border border-warn p-3 text-sm text-warn">
          <p className="font-bold">The automatic check found {props.problems.length === 1 ? 'a problem' : 'problems'}. This draft is never approved automatically.</p>
          <ul className="mt-1 list-disc pl-5">
            {props.problems.map((p) => (
              <li key={p}>It {p}.</li>
            ))}
          </ul>
        </div>
      )}
      {!locked && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-gold btn-sm" disabled={!!busy || !props.canApprove} title={props.blockNote} onClick={() => run('approve', { subject, body })}>
            {busy === 'approve' ? 'Working…' : props.status === 'approved' ? 'Save and keep approved' : 'Approve'}
          </button>
          <button type="button" className="btn-outline btn-sm" disabled={!!busy} onClick={() => run('save', { subject, body })}>
            {busy === 'save' ? 'Working…' : 'Save without approving'}
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            disabled={!!busy}
            onClick={() => {
              if (window.confirm('Write a new draft? The current text is replaced.')) run('redraft');
            }}
          >
            Write a new draft
          </button>
          {props.status === 'approved' && (
            <button type="button" className="btn-outline btn-sm" disabled={!!busy} onClick={() => run('unapprove')}>
              Take back approval
            </button>
          )}
        </div>
      )}
      {!props.canApprove && !locked && props.blockNote && <p className="text-sm text-warn">{props.blockNote}</p>}
      {error && <p className="text-sm text-bad">{error}</p>}
      {note && !error && <p className="text-sm text-ok">{note}</p>}
    </div>
  );
}
