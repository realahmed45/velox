import { ENGINE_LABELS } from '@velox/core/config';
import { connectDb } from '@velox/core/db';
import { Business, Scan } from '@velox/core/models';
import { reportUrl } from '@velox/core/public';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { badgeClass, fmtDate, scoreClass, usd } from '@/components/admin/format';
import { PageHeader, Section, Stat, TableWrap } from '@/components/admin/parts';
import { ApiForm, AutoRefresh } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Scan' };

const engineLabel = (e: string) => (ENGINE_LABELS as Record<string, string>)[e] ?? e;
const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? url : '#');
function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 40);
  }
}

export default async function ScanDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await adminOrRedirect();
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/.test(id)) notFound();
  await connectDb();
  const scan = await Scan.findById(id).lean();
  if (!scan) notFound();
  const business = await Business.findById(scan.businessId).lean();
  const active = scan.status === 'queued' || scan.status === 'running';
  const results = scan.results ?? [];
  const queries = [...new Set([...(scan.queries ?? []), ...results.map((r) => r.query)])];
  const engines = [...new Set([...(scan.engines ?? []), ...results.map((r) => r.engine)])];
  const perEngine = engines.map((engine) => {
    const rs = results.filter((r) => r.engine === engine);
    const ok = rs.filter((r) => !r.error);
    return { engine, mentions: ok.filter((r) => r.targetMentioned).length, total: ok.length, errors: rs.length - ok.length };
  });
  const pct = scan.progress?.total ? Math.round((100 * (scan.progress.done ?? 0)) / scan.progress.total) : 0;

  return (
    <>
      <AutoRefresh active={active} ms={2500} />
      <PageHeader title={business?.name ?? 'Scan'} sub={`${business?.niche ?? ''} in ${business?.city ?? ''} · ${scan.type} scan · ${fmtDate(scan.createdAt)}`}>
        {scan.status === 'done' && (
          <a href={reportUrl(String(scan._id))} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm">
            Report page (share link)
          </a>
        )}
        <Link href="/admin/scans" className="btn-outline btn-sm">
          Back to scans
        </Link>
      </PageHeader>

      {active && (
        <div className="card-gold mb-6">
          <p className="text-sm font-bold uppercase tracking-wider text-gold">
            {scan.status === 'queued' ? 'Queued: waiting for the worker' : `Scanning: ${scan.progress?.message || 'working'}`}
          </p>
          <div className="mt-3 h-2 w-full bg-ink-600">
            <div className="h-2 bg-gold transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-xs text-bone-dim">
            {scan.progress?.done ?? 0} of {scan.progress?.total ?? 0} AI answers
          </p>
        </div>
      )}
      {scan.status === 'failed' && (
        <div className="mb-6 border border-bad p-4 text-sm text-bad">Scan failed: {scan.error ?? 'unknown error'}</div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Status" value={<span className={badgeClass(scan.status)}>{scan.status}</span>} />
        <Stat
          label="Visibility score"
          value={<span className={scoreClass(scan.status === 'done' ? scan.score : null)}>{scan.status === 'done' ? scan.score : '—'}</span>}
          sub={scan.status === 'done' ? `Mentioned in ${scan.mentions} of ${scan.total} answers` : undefined}
        />
        <Stat label="Average rank when mentioned" value={scan.avgRank ?? '—'} />
        <Stat label="Cost" value={usd(scan.costUsd, 3)} sub={`${queries.length} questions × ${engines.length} engines`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Per engine">
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Engine</th>
                  <th>Mentioned</th>
                  <th>Errors</th>
                </tr>
              </thead>
              <tbody>
                {perEngine.map((e) => (
                  <tr key={e.engine}>
                    <td>{engineLabel(e.engine)}</td>
                    <td className={e.mentions ? 'text-ok' : 'text-bone-muted'}>
                      {e.mentions} / {e.total}
                    </td>
                    <td className={e.errors ? 'text-bad' : 'text-bone-dim'}>{e.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Section>

        <Section title="Competitors AI recommends">
          {(scan.competitors ?? []).length === 0 ? (
            <p className="text-sm text-bone-dim">None recorded.</p>
          ) : (
            <TableWrap>
              <table className="table">
                <thead>
                  <tr>
                    <th>Business</th>
                    <th>Domain</th>
                    <th>Mentions</th>
                  </tr>
                </thead>
                <tbody>
                  {scan.competitors.map((c, i) => (
                    <tr key={i}>
                      <td>{c.name}</td>
                      <td className="text-bone-dim">{c.domain || '—'}</td>
                      <td className="font-bold text-gold">{c.mentions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Section>
      </div>

      <Section title="Answers by question">
        {results.length === 0 && <p className="text-sm text-bone-dim">{active ? 'Answers will appear here when the scan finishes.' : 'No answers recorded.'}</p>}
        <div className="space-y-6">
          {queries.map((query) => {
            const rs = results.filter((r) => r.query === query);
            if (!rs.length) return null;
            return (
              <div key={query}>
                <p className="mb-2 text-sm font-bold">{query}</p>
                <div className="space-y-2">
                  {rs.map((r, i) => (
                    <details key={`${r.engine}-${i}`} className="border border-ink-600 bg-ink-900 p-3">
                      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                        <span className="w-28 shrink-0 font-semibold">{engineLabel(r.engine)}</span>
                        {r.error ? (
                          <span className="badge-bad">error</span>
                        ) : r.targetMentioned ? (
                          <span className="badge-ok">mentioned{r.targetRank ? ` · #${r.targetRank}` : ''}</span>
                        ) : (
                          <span className="badge">not mentioned</span>
                        )}
                        {r.source !== 'api' && <span className="badge">{r.source}</span>}
                        <span className="truncate text-xs text-bone-dim">
                          {r.error ?? (r.recommended ?? []).map((x) => x.name).slice(0, 5).join(', ')}
                        </span>
                      </summary>
                      <div className="mt-3 space-y-3">
                        {r.error && <p className="text-sm text-bad">{r.error}</p>}
                        {r.answerText && <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap font-sans text-sm text-bone-muted">{r.answerText}</pre>}
                        {(r.recommended ?? []).length > 0 && (
                          <div>
                            <p className="label">Recommended businesses</p>
                            <ol className="list-decimal pl-5 text-sm">
                              {r.recommended.map((x, j) => (
                                <li key={j}>
                                  {x.name}
                                  {x.domain ? <span className="text-bone-dim"> ({x.domain})</span> : null}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                        {(r.citations ?? []).length > 0 && (
                          <div>
                            <p className="label">Citations</p>
                            <ul className="flex flex-wrap gap-2 text-xs">
                              {r.citations.slice(0, 20).map((c, j) => (
                                <li key={j}>
                                  <a href={safeHref(c)} target="_blank" rel="noopener noreferrer nofollow" className="badge hover:border-gold hover:text-gold">
                                    {host(c)}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </details>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      {!active && queries.length > 0 && (
        <Section title="Manual check: Copilot / Meta AI">
          <p className="mb-4 text-sm text-bone-muted">
            These two have no suitable API. Ask the question in the tool yourself, paste the full answer here, and it is stored and scored like any other result.
          </p>
          <ApiForm
            url={`/api/admin/scans/${id}/manual`}
            fields={[
              {
                name: 'engine',
                label: 'AI tool',
                type: 'select',
                defaultValue: 'copilot',
                options: [
                  { value: 'copilot', label: 'Microsoft Copilot' },
                  { value: 'meta_ai', label: 'Meta AI' },
                ],
              },
              { name: 'query', label: 'Question asked', type: 'select', defaultValue: queries[0], options: queries.map((q) => ({ value: q, label: q })) },
              { name: 'answerText', label: 'Pasted answer', type: 'textarea', required: true },
            ]}
            submitLabel="Add manual result"
            success="Added and re-scored"
            reset
          />
        </Section>
      )}
    </>
  );
}
