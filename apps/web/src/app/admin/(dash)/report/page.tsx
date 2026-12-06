import { connectDb } from '@velox/core/db';
import { DailyReport } from '@velox/core/models';
import { computeDailyStats, type DailyStats } from '@velox/core/outreach/dailyReport';
import Link from 'next/link';
import { badgeClass, fmtDate, label } from '@/components/admin/format';
import { Empty, PageHeader, Section, Stat, TableWrap } from '@/components/admin/parts';
import { ActionButton } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Daily report' };

export default async function ReportPage() {
  await adminOrRedirect();
  await connectDb();
  const [today, past] = await Promise.all([computeDailyStats(), DailyReport.find({}).sort({ date: -1 }).limit(30).lean()]);
  const hasResend = !!(process.env.RESEND_API_KEY ?? '').trim() && !!(process.env.ADMIN_EMAIL ?? '').trim();
  const replyLine = (s: DailyStats) => Object.entries(s.replies ?? {}).map(([k, v]) => `${label(k)}: ${v}`).join(', ') || 'none';

  return (
    <>
      <PageHeader title="Daily report" sub={`Today so far (${today.date}, Asia/Karachi). The same numbers are emailed to you at 19:00.`}>
        <ActionButton url="/api/admin/jobs" body={{ type: 'report.daily' }} label="Save and email it now" doneLabel="Queued" />
      </PageHeader>
      {!hasResend && <div className="mb-6 border border-warn p-4 text-sm text-warn">The report is saved here every evening, but it cannot be emailed yet: RESEND_API_KEY (and ADMIN_EMAIL) are not set.</div>}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Agencies found" value={today.agenciesFound} />
        <Stat label="Researched" value={today.researched} sub={`${today.qualified} qualified`} />
        <Stat label="Emails sent" value={today.emailsSent} sub={`${today.followUpsSent} follow-ups · ${today.queued} waiting`} />
        <Stat label="Replies" value={today.repliesTotal} tone={today.repliesTotal ? 'ok' : undefined} sub={`${today.bounces} bounces`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Sent per account today">
          {today.sentByAccount.length === 0 ? (
            <Empty>No email accounts yet.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {today.sentByAccount.map((a) => (
                <li key={a.address} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{a.address}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-bone-muted">
                      {a.sent} of {a.limit} · {a.stage}
                    </span>
                    <span className={badgeClass(a.status)} title={a.pausedReason ?? undefined}>
                      {a.status}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Replies today">
          <p className="mb-3 text-sm text-bone-muted">By type: {replyLine(today)}</p>
          {today.interested.length === 0 ? (
            <Empty>No interested replies or questions today.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {today.interested.map((i) => (
                <li key={i.id}>
                  <span className={badgeClass(i.classification)}>{label(i.classification)}</span>{' '}
                  <Link href={`/admin/inbox?reply=${i.id}`} className="font-bold text-gold underline">
                    {i.agency || i.from}
                  </Link>{' '}
                  <span className="text-bone-muted">{i.summary}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section title="Earlier days">
        {past.length === 0 ? (
          <Empty>Nothing saved yet. A report is saved every evening at 19:00.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Found</th>
                  <th>Researched</th>
                  <th>Qualified</th>
                  <th>Sent</th>
                  <th>Replies</th>
                  <th>Bounces</th>
                  <th>Emailed to you</th>
                </tr>
              </thead>
              <tbody>
                {past.map((r) => {
                  const s = r.stats as DailyStats;
                  return (
                    <tr key={r.date}>
                      <td className="whitespace-nowrap font-semibold">{r.date}</td>
                      <td>{s.agenciesFound ?? 0}</td>
                      <td>{s.researched ?? 0}</td>
                      <td>{s.qualified ?? 0}</td>
                      <td>{s.emailsSent ?? 0}</td>
                      <td>
                        {s.repliesTotal ?? 0} <span className="text-xs text-bone-dim">{s.repliesTotal ? `(${replyLine(s)})` : ''}</span>
                      </td>
                      <td>{s.bounces ?? 0}</td>
                      <td>{r.sentAt ? fmtDate(r.sentAt) : 'no'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>
    </>
  );
}
