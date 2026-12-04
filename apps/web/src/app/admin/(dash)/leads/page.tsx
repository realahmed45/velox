import { connectDb } from '@velox/core/db';
import { Business, Lead, Scan } from '@velox/core/models';
import Link from 'next/link';
import { fmtDate, label, scoreClass } from '@/components/admin/format';
import { Empty, PageHeader, Pager, TableWrap } from '@/components/admin/parts';
import { InlineSelect } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Leads' };
const PER_PAGE = 50;
const STATUSES = ['new', 'contacted', 'won', 'lost'].map((s) => ({ value: s, label: s }));

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await adminOrRedirect();
  await connectDb();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const rows = await Lead.find({})
    .sort({ createdAt: -1 })
    .skip((page - 1) * PER_PAGE)
    .limit(PER_PAGE + 1)
    .lean();
  const leads = rows.slice(0, PER_PAGE);
  const [businesses, scans] = await Promise.all([
    Business.find({ _id: { $in: leads.map((l) => l.businessId).filter(Boolean) } })
      .select('name city niche')
      .lean(),
    Scan.find({ _id: { $in: leads.map((l) => l.scanId).filter(Boolean) } })
      .select('score mentions total status')
      .lean(),
  ]);
  const bizById = new Map(businesses.map((b) => [String(b._id), b]));
  const scanById = new Map(scans.map((s) => [String(s._id), s]));

  return (
    <>
      <PageHeader title="Leads" sub="People who ran the free scan on the website and asked for the full report." />
      {leads.length === 0 ? (
        <Empty>No inbound leads yet.</Empty>
      ) : (
        <TableWrap>
          <table className="table">
            <thead>
              <tr>
                <th>Contact</th>
                <th>Business</th>
                <th>Score</th>
                <th>Source</th>
                <th>Report</th>
                <th>Received</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => {
                const b = l.businessId ? bizById.get(String(l.businessId)) : undefined;
                const s = l.scanId ? scanById.get(String(l.scanId)) : undefined;
                return (
                  <tr key={String(l._id)}>
                    <td>
                      <span className="font-semibold">{l.name || '—'}</span>
                      <a href={`mailto:${l.email}`} className="block text-xs text-gold hover:underline">
                        {l.email}
                      </a>
                    </td>
                    <td>
                      {b?.name ?? '—'}
                      <span className="block text-xs text-bone-dim">{[b?.niche, b?.city].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td>
                      {s ? (
                        <Link href={`/admin/scans/${s._id}`} className={`font-bold hover:underline ${scoreClass(s.score)}`}>
                          {s.status === 'done' ? s.score : s.status}
                          {s.status === 'done' && (
                            <span className="block text-xs font-normal text-bone-dim">
                              {s.mentions}/{s.total} answers
                            </span>
                          )}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="text-bone-muted">{label(l.source)}</td>
                    <td className="text-xs">
                      {l.reportSentAt ? <span className="text-ok">sent {fmtDate(l.reportSentAt)}</span> : <span className="text-bone-dim">not sent yet</span>}
                    </td>
                    <td className="whitespace-nowrap text-xs text-bone-dim">{fmtDate(l.createdAt)}</td>
                    <td>
                      <InlineSelect url={`/api/admin/leads/${l._id}`} name="status" value={l.status} options={STATUSES} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Pager base="/admin/leads" params={{}} page={page} hasMore={rows.length > PER_PAGE} />
    </>
  );
}
