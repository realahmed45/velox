'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

export interface KitView {
  label: string;
  where: string;
  content: string;
  kind: 'text' | 'code';
}

/** The ready-made material for one task: copy each item to where it says, then tick the task off. */
export default function TaskKit({ taskId, kit, done }: { taskId: string; kit: KitView[]; done: boolean }) {
  const router = useRouter();
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function copy(item: KitView) {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopied(item.label);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setError('Could not copy automatically. Select the text and copy it by hand.');
    }
  }

  async function markDone() {
    setBusy(true);
    setError('');
    try {
      await api(`/api/portal/tasks/${taskId}/done`, { method: 'POST', body: {} });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
      setBusy(false);
    }
  }

  return (
    <details className="mt-3 border border-gold/60 p-3" open={!done && kit.length <= 2}>
      <summary className="cursor-pointer text-sm font-bold text-gold">
        {done ? 'Material we prepared' : `Ready for you: ${kit.length} ${kit.length === 1 ? 'item' : 'items'} to copy in`}
      </summary>
      <div className="mt-3 space-y-4">
        {kit.map((item) => (
          <div key={item.label}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold">{item.label}</p>
              <button type="button" className="btn-outline btn-sm" onClick={() => copy(item)}>
                {copied === item.label ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-1 text-xs text-bone-muted">{item.where}</p>
            <pre className={`mt-2 max-h-72 overflow-auto whitespace-pre-wrap border border-ink-600 bg-ink-900 p-3 text-xs text-bone-muted ${item.kind === 'code' ? 'font-mono' : 'font-sans'}`}>{item.content}</pre>
          </div>
        ))}
        {!done && (
          <div>
            <button type="button" className="btn-gold btn-sm" onClick={markDone} disabled={busy}>
              {busy ? 'Saving…' : 'I have done this'}
            </button>
            <p className="mt-2 text-xs text-bone-dim">Anything marked [ADD: …] needs a fact only you know. Stuck? Reply to any of our emails and we will help.</p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-bad">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
