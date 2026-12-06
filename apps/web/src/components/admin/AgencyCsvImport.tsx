'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

interface Report {
  rows: number;
  added: number;
  duplicates: number;
  problems: string[];
  columnsUsed: Record<string, string>;
}

/** Upload or paste a list of agencies collected by hand. Needs a "website" column; name, city, country and size are optional. */
export function AgencyCsvImport({ countries }: { countries: Array<{ code: string; name: string }> }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [country, setCountry] = useState('GB');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<Report | null>(null);

  async function send(csv: string) {
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const res = await api<{ report: Report }>('/api/admin/agencies/import', { body: { csv, country } });
      setReport(res.report);
      setText('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="agency-csv-file">
            CSV file
          </label>
          <input
            id="agency-csv-file"
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await send(await f.text());
              e.target.value = '';
            }}
            className="block w-full text-sm text-bone-muted file:mr-3 file:border file:border-gold file:bg-transparent file:px-3 file:py-1.5 file:text-xs file:font-bold file:uppercase file:text-gold"
          />
        </div>
        <div>
          <label className="label" htmlFor="agency-csv-country">
            Country, for rows that do not say
          </label>
          <select id="agency-csv-country" className="select" value={country} onChange={(e) => setCountry(e.target.value)}>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="agency-csv-text">
          Or paste rows here (first line = column names)
        </label>
        <textarea id="agency-csv-text" className="textarea" rows={4} placeholder={'name,website,city,size\nExample Agency,https://example.co.uk,Leeds,50 - 249'} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-outline btn-sm" disabled={busy || text.trim().length < 5} onClick={() => send(text)}>
          {busy ? 'Importing…' : 'Import pasted rows'}
        </button>
        {error && <span className="text-sm text-bad">{error}</span>}
      </div>
      {report && (
        <div className="border border-ink-600 p-3 text-xs text-bone-muted">
          <p className="text-ok">
            Added {report.added} of {report.rows} rows. {report.duplicates} were already in the system.
          </p>
          <p className="mt-1">
            Columns used:{' '}
            {Object.entries(report.columnsUsed)
              .map(([field, column]) => `${field} ← "${column}"`)
              .join(' · ')}
          </p>
          {report.problems.slice(0, 8).map((p) => (
            <p key={p} className="mt-1 text-warn">
              {p}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
