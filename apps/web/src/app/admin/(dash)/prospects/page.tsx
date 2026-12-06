import { connectDb } from '@velox/core/db';
import { Agency, AGENCY_STATUSES, CostEstimate, ToolDetection } from '@velox/core/models';
import { MARKETS } from '@velox/core/research/markets';
import Link from 'next/link';
import { badgeClass, label, money } from '@/components/admin/format';
import { Empty, PageHeader, Pager, Section, TableWrap } from '@/components/admin/parts';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Prospects' };

const PAGE_SIZE = 50;
type Search = { status?: string; country?: string; minSaving?: string; q?: string; page?: string };

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await adminOrRedirect();
  await connectDb();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const minSaving = Math.max(0, Number(sp.minSaving) || 0);

  const filter: Record<string, unknown> = {};
  if (sp.status && (AGENCY_STATUSES as readonly string[]).includes(sp.status)) filter.status = sp.status;
  if (sp.country) filter.country = sp.country.toUpperCase().slice(0, 2);
  if (sp.q) filter.$or = [{ name: { $regex: sp.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }, { domain: { $regex: sp.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }];
  if (minSaving) {
    const ids = await CostEstimate.find({ savingMonthlyUsd: { $gte: minSaving } }).distinct('agencyId');
    filter._id = { $in: ids };
  }

  const [agencies, counts] = await Promise.all([
    Agency.find(filter)
      .sort({ researchedAt: -1, createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE + 1)
      .lean(),
    Agency.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const hasMore = agencies.length > PAGE_SIZE;
  const rows = agencies.slice(0, PAGE_SIZE);
  const ids = rows.map((a) => a._id);
  const [estimates, detections] = await Promise.all([CostEstimate.find({ agencyId: { $in: ids } }).lean(), ToolDetection.find({ agencyId: { $in: ids } }).select('agencyId toolName confidence').lean()]);
  const estimateOf = new Map(estimates.map((e) => [String(e.agencyId), e]));
  const toolsOf = (id: unknown) => detections.filter((d) => String(d.agencyId) === String(id));
  const total = counts.reduce((a, c) => a + c.n, 0);

  return (
    <>
      <PageHeader title="Prospects" sub="Every agency in the system, with what the research found. Figures are estimates from public information." />

      <Section title="Filter">
        <form className="grid gap-4 sm:grid-cols-5" method="get">
          <div>
            <label className="label" htmlFor="f-status">
              Status
            </label>
            <select id="f-status" name="status" className="select" defaultValue={sp.status ?? ''}>
              <option value="">All ({total})</option>
              {AGENCY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {label(s)} ({counts.find((c) => c._id === s)?.n ?? 0})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-country">
              Country
            </label>
            <select id="f-country" name="country" className="select" defaultValue={sp.country ?? ''}>
              <option value="">All</option>
              {MARKETS.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-saving">
              Saving at least ($ / month)
            </label>
            <input id="f-saving" name="minSaving" type="number" min="0" step="100" className="input" defaultValue={minSaving || ''} />
          </div>
          <div>
            <label className="label" htmlFor="f-q">
              Name or website
            </label>
            <input id="f-q" name="q" className="input" defaultValue={sp.q ?? ''} />
          </div>
          <div className="flex items-end gap-2">
            <button type="submit" className="btn-gold btn-sm">
              Apply
            </button>
            <Link href="/admin/prospects" className="btn-outline btn-sm">
              Clear
            </Link>
          </div>
        </form>
      </Section>

      <Section title={`Agencies (${rows.length}${hasMore ? '+' : ''})`}>
        {rows.length === 0 ? (
          <Empty>Nothing here yet. Start a campaign or import a list on the Campaigns page.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Agency</th>
                  <th>Where</th>
                  <th>Staff</th>
                  <th>Tools found</th>
                  <th>Replaceable bill</th>
                  <th>Saving</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const e = estimateOf.get(String(a._id));
                  const tools = toolsOf(a._id);
                  return (
                    <tr key={String(a._id)}>
                      <td>
                        <Link href={`/admin/prospects/${a._id}`} className="font-semibold hover:text-gold">
                          {a.name}
                        </Link>
                        <p className="text-xs text-bone-dim">{a.domain}</p>
                      </td>
                      <td className="whitespace-nowrap">{[a.city, a.country].filter(Boolean).join(', ') || '—'}</td>
                      <td>{a.headcountEstimate ?? '—'}</td>
                      <td className="max-w-xs text-xs">
                        {tools.length
                          ? tools.map((t, i) => (
                              <span key={t.toolName} className={t.confidence === 'confirmed' ? 'text-bone' : 'text-bone-muted'}>
                                {t.toolName}
                                {t.confidence === 'likely' ? ' (likely)' : ''}
                                {i < tools.length - 1 ? ', ' : ''}
                              </span>
                            ))
                          : '—'}
                      </td>
                      <td className="whitespace-nowrap">{e ? `${money(e.replaceableBaseUsd)} / mo` : '—'}</td>
                      <td className="whitespace-nowrap">{e && e.savingMonthlyUsd ? `${money(e.savingMonthlyUsd)} / mo` : '—'}</td>
                      <td className="max-w-xs">
                        <span className={badgeClass(a.status)}>{label(a.status)}</span>
                        {(a.skipReason || a.researchError) && <p className="mt-1 text-xs text-bone-dim">{(a.skipReason || a.researchError || '').slice(0, 110)}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )}
        <Pager base="/admin/prospects" params={{ status: sp.status, country: sp.country, minSaving: sp.minSaving, q: sp.q }} page={page} hasMore={hasMore} />
      </Section>
    </>
  );
}
