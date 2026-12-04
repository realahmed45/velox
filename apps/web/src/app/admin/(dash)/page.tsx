import { connectDb } from '@velox/core/db';
import { Campaign, getSettings, Job } from '@velox/core/models';
import { computeDailyStats } from '@velox/core/outreach/dailyReport';
import { campaignProgress, todayRecommendations } from '@velox/core/outreach/overview';
import { engineStatus } from '@velox/core/scanner/engines';
import Link from 'next/link';
import { label, usd } from '@/components/admin/format';
import { PageHeader, Section, Stat, TableWrap } from '@/components/admin/parts';
import { TodayPanel } from '@/components/admin/TodayPanel';
import { Toggle } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Today' };

export default async function TodayPage() {
  await adminOrRedirect();
  await connectDb();
  const [stats, settings, campaigns, failedJobs] = await Promise.all([
    computeDailyStats(),
    getSettings(),
    Campaign.find({}).sort({ active: -1, createdAt: -1 }).lean(),
    Job.countDocuments({ status: 'failed', updatedAt: { $gte: new Date(Date.now() - 864e5) } }),
  ]);
  const [recs, progress] = await Promise.all([todayRecommendations(), campaignProgress()]);
  const engines = engineStatus();
  const recBadge = { do: ['badge-gold', 'to do'], warn: ['badge-bad', 'problem'], info: ['badge', 'info'] } as const;
  const capReached = stats.scanSpendUsd >= stats.spendCapUsd;
  const replyLine = Object.entries(stats.replies).map(([k, v]) => `${label(k)} ${v}`).join(' · ');

  return (
    <>
      <PageHeader title="Today" sub={`${stats.date} · Find leads → Scan leads → Start sending`} />

      <div className="mb-6 grid gap-3 md:grid-cols-2">
        <Toggle url="/api/admin/settings" name="autopilot" value={!!settings.autopilot} label="Autopilot" hint="When ON, the worker presses the three buttons for every active campaign each weekday." />
        <Toggle url="/api/admin/settings" name="pauseAllSending" value={!!settings.pauseAllSending} label="Pause all sending" danger hint="Kill switch. When ON, no outreach email leaves any account." />
      </div>

      <Section title="Recommended for today">
        <ul className="divide-y divide-ink-600">
          {recs.map((r) => (
            <li key={r.title} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3 text-sm first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  <span className={`${recBadge[r.level][0]} mr-2`}>{recBadge[r.level][1]}</span>
                  {r.title}
                </p>
                <p className="mt-1 text-bone-muted">{r.detail}</p>
              </div>
              {r.href && (
                <Link href={r.href} className="btn-outline btn-sm shrink-0">
                  {r.action ?? 'Open'}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Campaigns in progress" right={<Link href="/admin/campaigns" className="btn-outline btn-sm">All campaigns</Link>}>
        {progress.campaigns.filter((c) => c.active).length === 0 ? (
          <p className="text-sm text-bone-dim">No active campaign.</p>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Stage</th>
                  <th>Day</th>
                  <th>Waiting</th>
                  <th>Emailed</th>
                  <th>Interested</th>
                  <th>Run by</th>
                </tr>
              </thead>
              <tbody>
                {progress.campaigns
                  .filter((c) => c.active)
                  .map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link href={`/admin/prospects?campaign=${c.id}`} className="font-semibold text-gold hover:underline">
                          {c.name}
                        </Link>
                        <span className="mt-1 block max-w-md text-xs text-bone-dim">{c.next}</span>
                      </td>
                      <td>
                        <span className={c.stage === 'finished' ? 'badge-warn' : c.stage === 'not_started' ? 'badge' : 'badge-ok'}>{c.stageLabel}</span>
                      </td>
                      <td className="whitespace-nowrap">{c.day ? `${c.day} of about ${c.expectedDays}` : '—'}</td>
                      <td>{c.waiting}</td>
                      <td>{c.emailed}</td>
                      <td>{c.interested}</td>
                      <td>
                        <span className={c.handledBy === 'autopilot' ? 'badge-ok' : 'badge-warn'}>{c.handledBy === 'autopilot' ? 'Autopilot' : 'You (manual)'}</span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <Section title="Daily flow">
        <TodayPanel campaigns={campaigns.map((c) => ({ id: String(c._id), name: c.name, niche: c.niche, city: c.city, active: c.active }))} />
      </Section>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Leads found" value={stats.leadsFound} />
        <Stat label="Scanned" value={stats.scanned} />
        <Stat label="Qualified" value={stats.qualified} tone="gold" />
        <Stat label="Emails sent" value={stats.emailsSent} />
        <Stat label="Replies" value={stats.repliesTotal} sub={replyLine || undefined} tone={stats.repliesTotal ? 'ok' : undefined} />
        <Stat label="Bounces" value={stats.bounces} tone={stats.bounces ? 'bad' : undefined} />
        <Stat label="Scan spend" value={usd(stats.scanSpendUsd)} sub={`cap ${usd(stats.spendCapUsd)}${capReached ? ' — reached, outreach scans stopped' : ''} · writer ${usd(stats.writerSpendUsd)}`} tone={capReached ? 'bad' : undefined} />
        <Stat label="Free scans" value={stats.freeScans} sub={`${stats.newLeads} leads · ${stats.newClients} new clients`} />
      </div>

      <Section title="Interested replies and questions today" right={<Link href="/admin/inbox" className="btn-outline btn-sm">Open inbox</Link>}>
        {stats.interested.length === 0 ? (
          <p className="text-sm text-bone-dim">None yet today.</p>
        ) : (
          <ul className="space-y-2">
            {stats.interested.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className={r.classification === 'interested' ? 'badge-ok' : 'badge-warn'}>{r.classification}</span>
                <Link href={`/admin/inbox?reply=${r.id}`} className="font-semibold text-gold hover:underline">
                  {r.business || r.from}
                </Link>
                <span className="text-bone-muted">{r.summary}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Sending accounts" right={<Link href="/admin/accounts" className="btn-outline btn-sm">Manage</Link>}>
          {stats.sentByAccount.length === 0 ? (
            <p className="text-sm text-bone-dim">No email accounts yet. Add the Gmail accounts under Email accounts.</p>
          ) : (
            <TableWrap>
              <table className="table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Sent today</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.sentByAccount.map((a) => (
                    <tr key={a.address}>
                      <td>{a.address}</td>
                      <td>
                        {a.sent} / {a.limit} <span className="text-xs text-bone-dim">({a.stage})</span>
                      </td>
                      <td>
                        <span className={a.status === 'active' ? 'badge-ok' : 'badge-bad'}>{a.status}</span>
                        {a.pausedReason && <span className="mt-1 block text-xs text-bad">{a.pausedReason}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Section>

        <Section title="AI engines">
          <ul className="space-y-2 text-sm">
            {engines.map((e) => (
              <li key={e.id} className="flex items-center justify-between">
                <span>{e.label}</span>
                <span className={e.configured ? 'badge-ok' : 'badge-bad'}>{e.configured ? 'configured' : 'missing key or model'}</span>
              </li>
            ))}
            <li className="flex items-center justify-between border-t border-ink-600 pt-2 text-bone-muted">
              <span>Copilot · Meta AI</span>
              <span className="badge">manual spot-check</span>
            </li>
          </ul>
          {failedJobs > 0 && <p className="mt-4 text-sm text-bad">{failedJobs} job(s) failed in the last 24 hours. See the live jobs table above.</p>}
        </Section>
      </div>
    </>
  );
}
