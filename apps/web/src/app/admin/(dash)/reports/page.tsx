import { connectDb } from '@velox/core/db';
import { DailyReport, Spend } from '@velox/core/models';
import { fmtDate, label, usd } from '@/components/admin/format';
import { Empty, PageHeader, Section, TableWrap } from '@/components/admin/parts';
import { ActionButton } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reports' };

const num = (v: unknown) => (typeof v === 'number' ? v : 0);

export default async function ReportsPage() {
  await adminOrRedirect();
  await connectDb();
  const [reports, spend] = await Promise.all([DailyReport.find({}).sort({ date: -1 }).limit(60).lean(), Spend.find({}).sort({ date: -1 }).limit(30).lean()]);
  const spendTotal = spend.reduce((s, d) => s + (d.scanUsd ?? 0) + (d.writerUsd ?? 0), 0);

  return (
    <>
      <PageHeader title="Reports" sub="Daily report history and AI spend.">
        <ActionButton url="/api/admin/jobs" body={{ type: 'report.daily' }} label="Send daily report now" className="btn-gold btn-sm" doneLabel="Queued" />
      </PageHeader>

      <Section title="Daily reports">
        {reports.length === 0 ? (
          <Empty>No daily reports yet. The first one is sent at 19:00 Asia/Karachi.</Empty>
        ) : (
          <div className="space-y-2">
            {reports.map((r) => {
              const s = (r.stats ?? {}) as Record<string, any>;
              const replies = Object.entries((s.replies ?? {}) as Record<string, number>);
              return (
                <details key={r.date} className="border border-ink-600 bg-ink-900 p-3">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="font-bold">{r.date}</span>
                    <span className="text-bone-muted">
                      {num(s.leadsFound)} leads · {num(s.qualified)} qualified · {num(s.emailsSent)} sent · {num(s.repliesTotal)} replies · {num(s.bounces)} bounces
                    </span>
                    <span className="ml-auto text-xs">{r.sentAt ? <span className="text-ok">emailed {fmtDate(r.sentAt)}</span> : <span className="text-bone-dim">not emailed</span>}</span>
                  </summary>
                  <div className="mt-3 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
                    {[
                      ['Leads found', num(s.leadsFound)],
                      ['Scanned', num(s.scanned)],
                      ['Qualified', num(s.qualified)],
                      ['Emails sent', num(s.emailsSent)],
                      ['Replies', num(s.repliesTotal)],
                      ['Bounces', num(s.bounces)],
                      ['Scan spend', usd(s.scanSpendUsd)],
                      ['Writer spend', usd(s.writerSpendUsd)],
                      ['Free scans', num(s.freeScans)],
                      ['New website leads', num(s.newLeads)],
                      ['New paying clients', num(s.newClients)],
                    ].map(([k, v]) => (
                      <div key={String(k)} className="flex justify-between border-b border-ink-600 py-1">
                        <span className="text-bone-muted">{k}</span>
                        <span className="font-semibold">{v}</span>
                      </div>
                    ))}
                  </div>
                  {replies.length > 0 && <p className="mt-3 text-xs text-bone-muted">Replies: {replies.map(([k, v]) => `${label(k)} ${v}`).join(' · ')}</p>}
                  {Array.isArray(s.sentByAccount) && s.sentByAccount.length > 0 && (
                    <p className="mt-2 text-xs text-bone-muted">
                      Accounts: {s.sentByAccount.map((a: any) => `${a.address} ${a.sent}/${a.limit} (${a.status})`).join(' · ')}
                    </p>
                  )}
                  {Array.isArray(s.interested) && s.interested.length > 0 && (
                    <ul className="mt-3 space-y-1 text-sm">
                      {s.interested.map((i: any) => (
                        <li key={i.id}>
                          <a href={`/admin/inbox?reply=${i.id}`} className="font-semibold text-gold hover:underline">
                            {i.business || i.from}
                          </a>{' '}
                          <span className="text-bone-muted">{i.summary}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              );
            })}
          </div>
        )}
      </Section>

      <Section title="Spend history (last 30 days)" right={<span className="text-sm text-bone-muted">Total {usd(spendTotal)}</span>}>
        {spend.length === 0 ? (
          <Empty>No AI spend recorded yet.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Date (UTC)</th>
                  <th>Scans</th>
                  <th>Writer / classifier</th>
                  <th>Total</th>
                  <th>AI calls</th>
                </tr>
              </thead>
              <tbody>
                {spend.map((d) => (
                  <tr key={d.date}>
                    <td>{d.date}</td>
                    <td>{usd(d.scanUsd, 3)}</td>
                    <td>{usd(d.writerUsd, 3)}</td>
                    <td className="font-bold">{usd((d.scanUsd ?? 0) + (d.writerUsd ?? 0), 3)}</td>
                    <td className="text-bone-dim">{d.calls ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <p className="mt-3 text-xs text-bone-dim">Figures are estimates from token usage and the price table in the code. Check each provider’s billing page for exact charges.</p>
      </Section>
    </>
  );
}
