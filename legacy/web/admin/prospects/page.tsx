import { connectDb } from '@velox/core/db';
import { Business, Campaign, Prospect, PROSPECT_STATUSES } from '@velox/core/models';
import Link from 'next/link';
import { badgeClass, fmtDate, label, scoreClass } from '@/components/admin/format';
import { Empty, PageHeader, Pager, TableWrap } from '@/components/admin/parts';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Prospects' };
const PER_PAGE = 50;

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await adminOrRedirect();
  await connectDb();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const campaign = /^[a-f0-9]{24}$/.test(sp.campaign ?? '') ? sp.campaign! : '';
  const status = (PROSPECT_STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : '';
  const maxScore = sp.maxScore !== undefined && sp.maxScore !== '' && Number.isFinite(Number(sp.maxScore)) ? Number(sp.maxScore) : null;

  const filter: Record<string, unknown> = {};
  if (campaign) filter.campaignId = campaign;
  if (status) filter.status = status;
  if (maxScore !== null) filter.score = { $lte: maxScore };

  const [campaigns, rows, total] = await Promise.all([
    Campaign.find({}).sort({ createdAt: -1 }).select('name').lean(),
    Prospect.find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * PER_PAGE)
      .limit(PER_PAGE + 1)
      .lean(),
    Prospect.countDocuments(filter),
  ]);
  const prospects = rows.slice(0, PER_PAGE);
  const businesses = await Business.find({ _id: { $in: prospects.map((p) => p.businessId) } })
    .select('name city website')
    .lean();
  const bizById = new Map(businesses.map((b) => [String(b._id), b]));
  const campById = new Map(campaigns.map((c) => [String(c._id), c.name]));

  return (
    <>
      <PageHeader title="Prospects" sub={`${total} matching`} />
      <form method="get" className="card mb-6 grid gap-4 sm:grid-cols-4">
        <div>
          <label className="label" htmlFor="f-campaign">
            Campaign
          </label>
          <select id="f-campaign" name="campaign" className="select" defaultValue={campaign}>
            <option value="">All campaigns</option>
            {campaigns.map((c) => (
              <option key={String(c._id)} value={String(c._id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-status">
            Status
          </label>
          <select id="f-status" name="status" className="select" defaultValue={status}>
            <option value="">Any status</option>
            {PROSPECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-score">
            Max score
          </label>
          <input id="f-score" name="maxScore" type="number" min={0} max={100} className="input" defaultValue={maxScore ?? ''} placeholder="e.g. 20" />
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" className="btn-gold">
            Filter
          </button>
          <Link href="/admin/prospects" className="btn-outline">
            Reset
          </Link>
        </div>
      </form>

      {prospects.length === 0 ? (
        <Empty>No prospects match. Run Find leads on the Today page.</Empty>
      ) : (
        <TableWrap>
          <table className="table">
            <thead>
              <tr>
                <th>Business</th>
                <th>Campaign</th>
                <th>Email</th>
                <th>Score</th>
                <th>Status</th>
                <th>Last contact</th>
              </tr>
            </thead>
            <tbody>
              {prospects.map((p) => {
                const b = bizById.get(String(p.businessId));
                return (
                  <tr key={String(p._id)}>
                    <td>
                      <Link href={`/admin/prospects/${p._id}`} className="font-semibold text-gold hover:underline">
                        {b?.name ?? 'Unknown business'}
                      </Link>
                      <span className="block text-xs text-bone-dim">{b?.city}</span>
                    </td>
                    <td className="text-bone-muted">{campById.get(String(p.campaignId)) ?? '—'}</td>
                    <td className="text-bone-muted">{p.email || '—'}</td>
                    <td className={`font-bold ${scoreClass(p.score)}`}>
                      {typeof p.score === 'number' ? p.score : '—'}
                      {typeof p.total === 'number' && p.total > 0 && (
                        <span className="block text-xs font-normal text-bone-dim">
                          {p.mentions ?? 0}/{p.total}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={badgeClass(p.status)}>{label(p.status)}</span>
                      {p.skipReason && <span className="mt-1 block text-xs text-bone-dim">{p.skipReason}</span>}
                    </td>
                    <td className="whitespace-nowrap text-xs text-bone-dim">
                      {fmtDate(p.lastContactAt)}
                      {p.followUpCount > 0 && <span className="block">{p.followUpCount} follow-up(s)</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Pager
        base="/admin/prospects"
        params={{ campaign, status, maxScore: maxScore === null ? '' : String(maxScore) }}
        page={page}
        hasMore={rows.length > PER_PAGE}
      />
    </>
  );
}
