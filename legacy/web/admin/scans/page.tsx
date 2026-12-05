import { connectDb } from '@velox/core/db';
import { Business, Scan } from '@velox/core/models';
import { getSpendToday } from '@velox/core/scanner/spend';
import Link from 'next/link';
import { badgeClass, fmtDate, scoreClass, usd } from '@/components/admin/format';
import { Empty, PageHeader, Pager, Section, TableWrap } from '@/components/admin/parts';
import { ApiForm, AutoRefresh } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Scans' };
const PER_PAGE = 40;
const TYPES = ['free', 'manual', 'audit', 'weekly', 'outreach'];

export default async function ScansPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await adminOrRedirect();
  await connectDb();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const type = TYPES.includes(sp.type ?? '') ? sp.type! : '';
  // Outreach scans (one per prospect) are hidden unless asked for: they would drown everything else.
  const filter = type ? { type } : { type: { $ne: 'outreach' } };

  const [rows, spend] = await Promise.all([
    Scan.find(filter)
      .select('businessId type status score mentions total costUsd createdAt progress')
      .sort({ createdAt: -1 })
      .skip((page - 1) * PER_PAGE)
      .limit(PER_PAGE + 1)
      .lean(),
    getSpendToday(),
  ]);
  const scans = rows.slice(0, PER_PAGE);
  const businesses = await Business.find({ _id: { $in: scans.map((s) => s.businessId) } })
    .select('name city niche')
    .lean();
  const bizById = new Map(businesses.map((b) => [String(b._id), b]));
  const active = scans.some((s) => s.status === 'queued' || s.status === 'running');

  return (
    <>
      <AutoRefresh active={active} ms={4000} />
      <PageHeader title="Scans" sub={`Scan spend today ${usd(spend.scanUsd)} of ${usd(spend.capUsd)} cap`} />

      <Section title="Run a manual scan">
        <ApiForm
          url="/api/admin/scans"
          fields={[
            { name: 'businessName', label: 'Business name', required: true, placeholder: 'Smile Dental Care' },
            { name: 'city', label: 'City', required: true, placeholder: 'Manchester' },
            { name: 'niche', label: 'Service type (singular)', required: true, placeholder: 'dentist' },
            { name: 'website', label: 'Website (optional, improves matching)', placeholder: 'smiledental.co.uk' },
            {
              name: 'scanType',
              label: 'Depth',
              type: 'select',
              defaultValue: 'manual',
              options: [
                { value: 'manual', label: 'Full: up to 30 questions × 5 engines' },
                { value: 'audit', label: 'Audit (same depth, saved as an audit)' },
              ],
            },
          ]}
          submitLabel="Run scan"
          redirectPrefix="/admin/scans/"
          redirectKey="scanId"
        />
      </Section>

      <div className="mb-4 flex flex-wrap gap-2">
        <Link href="/admin/scans" className={!type ? 'badge-gold' : 'badge hover:border-gold hover:text-gold'}>
          All except outreach
        </Link>
        {TYPES.map((t) => (
          <Link key={t} href={`/admin/scans?type=${t}`} className={type === t ? 'badge-gold' : 'badge hover:border-gold hover:text-gold'}>
            {t}
          </Link>
        ))}
      </div>

      {scans.length === 0 ? (
        <Empty>No scans yet.</Empty>
      ) : (
        <TableWrap>
          <table className="table">
            <thead>
              <tr>
                <th>Business</th>
                <th>Type</th>
                <th>Status</th>
                <th>Score</th>
                <th>Cost</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {scans.map((s) => {
                const b = bizById.get(String(s.businessId));
                return (
                  <tr key={String(s._id)}>
                    <td>
                      <Link href={`/admin/scans/${s._id}`} className="font-semibold text-gold hover:underline">
                        {b?.name ?? 'Unknown business'}
                      </Link>
                      <span className="block text-xs text-bone-dim">{[b?.niche, b?.city].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td>{s.type}</td>
                    <td>
                      <span className={badgeClass(s.status)}>{s.status}</span>
                      {s.status === 'running' && s.progress?.total ? (
                        <span className="ml-2 text-xs text-bone-dim">
                          {s.progress.done}/{s.progress.total}
                        </span>
                      ) : null}
                    </td>
                    <td className={`font-bold ${scoreClass(s.status === 'done' ? s.score : null)}`}>
                      {s.status === 'done' ? s.score : '—'}
                      {s.status === 'done' && (
                        <span className="block text-xs font-normal text-bone-dim">
                          {s.mentions}/{s.total}
                        </span>
                      )}
                    </td>
                    <td className="text-bone-dim">{usd(s.costUsd, 3)}</td>
                    <td className="whitespace-nowrap text-xs text-bone-dim">{fmtDate(s.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Pager base="/admin/scans" params={{ type }} page={page} hasMore={rows.length > PER_PAGE} />
    </>
  );
}
