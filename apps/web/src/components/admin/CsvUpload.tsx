'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

interface Report {
  rows: number;
  imported: number;
  columnsUsed: Record<string, string>;
  missing: string[];
  problems: string[];
}

/** Pick a CSV file and import it. Shows which column was used for what, so a wrong match is easy to spot. */
export function CsvUpload({ file, label }: { file: 'tools' | 'replacements'; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<Report | null>(null);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const csv = await picked.text();
      const res = await api<{ report: Report }>('/api/admin/data', { body: { file, csv } });
      setReport(res.report);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  return (
    <div>
      <label className="label" htmlFor={`csv-${file}`}>
        {label}
      </label>
      <input id={`csv-${file}`} type="file" accept=".csv,text/csv" disabled={busy} onChange={onPick} className="block w-full text-sm text-bone-muted file:mr-3 file:border file:border-gold file:bg-transparent file:px-3 file:py-1.5 file:text-xs file:font-bold file:uppercase file:text-gold" />
      {busy && <p className="mt-2 text-sm text-bone-muted">Importing…</p>}
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      {report && (
        <div className="mt-3 border border-ink-600 p-3 text-xs text-bone-muted">
          <p className="text-ok">
            Imported {report.imported} of {report.rows} rows.
          </p>
          <p className="mt-2">
            Columns used:{' '}
            {Object.entries(report.columnsUsed)
              .map(([field, column]) => `${field} ← "${column}"`)
              .join(' · ')}
          </p>
          {report.missing.length > 0 && <p className="mt-2 text-warn">No column found for: {report.missing.join(', ')}</p>}
          {report.problems.map((p) => (
            <p key={p} className="mt-1 text-warn">
              {p}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
