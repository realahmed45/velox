import { button, esc, layout, sendEmail } from '../email/resend';
import { adminEmail, adminTimezone, appUrl } from '../env';
import { Business, Campaign, Client, DailyReport, EmailAccount, getSettings, InboundReply, Lead, OutboundEmail, Prospect, Scan } from '../models/index';
import { enqueue } from '../queue';
import { getSpendToday } from '../scanner/spend';
import { dailyLimitFor, rampStage } from './accounts';
import { dateKeyIn, startOfDayIn } from './time';

export interface DailyStats {
  date: string;
  leadsFound: number;
  scanned: number;
  qualified: number;
  emailsSent: number;
  sentByAccount: Array<{ address: string; sent: number; limit: number; status: string; pausedReason?: string | null; stage: string }>;
  replies: Record<string, number>;
  repliesTotal: number;
  bounces: number;
  scanSpendUsd: number;
  writerSpendUsd: number;
  spendCapUsd: number;
  freeScans: number;
  newLeads: number;
  newClients: number;
  interested: Array<{ id: string; business: string; from: string; summary: string; classification: string }>;
}

/** Numbers for "today" in ADMIN_TIMEZONE. Used by the dashboard (live) and the 7pm report. */
export async function computeDailyStats(now = new Date()): Promise<DailyStats> {
  const tz = adminTimezone();
  const from = startOfDayIn(tz, now);
  const range = { $gte: from, $lte: now };

  const [leadsFound, scannedIds, emailsSent, bounces, freeScans, newLeads, newClients, accounts, replyAgg, interestedDocs, spend] = await Promise.all([
    Prospect.countDocuments({ createdAt: range }),
    Scan.find({ type: 'outreach', createdAt: range }).distinct('_id'),
    OutboundEmail.countDocuments({ sentAt: range, status: { $in: ['sent', 'bounced'] } }),
    InboundReply.countDocuments({ classification: 'bounce', createdAt: range }),
    Scan.countDocuments({ type: 'free', createdAt: range }),
    Lead.countDocuments({ createdAt: range }),
    Client.countDocuments({ createdAt: range }),
    EmailAccount.find({}).lean(),
    InboundReply.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: range, classification: { $ne: 'bounce' } } }, { $group: { _id: '$classification', n: { $sum: 1 } } }]),
    InboundReply.find({ createdAt: range, classification: { $in: ['interested', 'question'] } }).sort({ createdAt: -1 }).limit(25).lean(),
    getSpendToday(),
  ]);

  const qualified = scannedIds.length ? await Prospect.countDocuments({ scanId: { $in: scannedIds }, status: { $ne: 'skipped' } }) : 0;
  const sentAgg = await OutboundEmail.aggregate<{ _id: unknown; n: number }>([
    { $match: { sentAt: range, status: { $in: ['sent', 'bounced'] } } },
    { $group: { _id: '$emailAccountId', n: { $sum: 1 } } },
  ]);
  const sentMap = new Map(sentAgg.map((s) => [String(s._id), s.n]));

  const prospects = await Prospect.find({ _id: { $in: interestedDocs.map((r) => r.prospectId) } }).lean();
  const businesses = await Business.find({ _id: { $in: prospects.map((p) => p.businessId) } }).lean();
  const bizByProspect = new Map(prospects.map((p) => [String(p._id), businesses.find((b) => String(b._id) === String(p.businessId))?.name ?? '']));

  const replies: Record<string, number> = {};
  for (const r of replyAgg) replies[r._id] = r.n;

  return {
    date: dateKeyIn(tz, now),
    leadsFound,
    scanned: scannedIds.length,
    qualified,
    emailsSent,
    sentByAccount: accounts.map((a) => ({
      address: a.address,
      sent: sentMap.get(String(a._id)) ?? 0,
      limit: dailyLimitFor(a.startedAt, now),
      status: a.status,
      pausedReason: a.pausedReason,
      stage: rampStage(a.startedAt, now),
    })),
    replies,
    repliesTotal: Object.values(replies).reduce((a, b) => a + b, 0),
    bounces,
    scanSpendUsd: Math.round(spend.scanUsd * 1000) / 1000,
    writerSpendUsd: Math.round(spend.writerUsd * 1000) / 1000,
    spendCapUsd: spend.capUsd,
    freeScans,
    newLeads,
    newClients,
    interested: interestedDocs.map((r) => ({
      id: String(r._id),
      business: bizByProspect.get(String(r.prospectId)) ?? '',
      from: r.fromAddress ?? '',
      summary: r.aiSummary ?? '',
      classification: r.classification,
    })),
  };
}

function reportHtml(s: DailyStats): string {
  const row = (label: string, value: string | number) =>
    `<tr><td style="padding:7px 0;border-bottom:1px solid #eee;color:#555">${esc(label)}</td><td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right;font-weight:700">${esc(value)}</td></tr>`;
  const replyLine = Object.entries(s.replies).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ') || 'none';
  const accounts = s.sentByAccount
    .map((a) => `<tr><td style="padding:5px 0;color:#555">${esc(a.address)}</td><td style="padding:5px 0;text-align:right">${a.sent}/${a.limit} · <span style="color:${a.status === 'active' ? '#2e7d32' : '#c62828'}">${esc(a.status)}${a.pausedReason ? ` (${esc(a.pausedReason)})` : ''}</span></td></tr>`)
    .join('');
  const interested = s.interested.length
    ? `<h3 style="margin:24px 0 8px">Interested replies and questions</h3><ul style="padding-left:18px">${s.interested
        .map((i) => `<li style="margin-bottom:8px"><a href="${appUrl()}/admin/inbox?reply=${i.id}" style="color:#8a6d2f;font-weight:700">${esc(i.business || i.from)}</a> — ${esc(i.summary)}</li>`)
        .join('')}</ul>`
    : '<p style="color:#777">No interested replies today.</p>';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${row('Leads found', s.leadsFound)}${row('Scanned', s.scanned)}${row('Qualified', s.qualified)}
    ${row('Emails sent', s.emailsSent)}${row('Replies', `${s.repliesTotal} (${replyLine})`)}${row('Bounces', s.bounces)}
    ${row('Scan spend today', `$${s.scanSpendUsd.toFixed(2)} of $${s.spendCapUsd} cap`)}${row('Writer spend today', `$${s.writerSpendUsd.toFixed(2)}`)}
    ${row('Free scans on the website', s.freeScans)}${row('New website leads', s.newLeads)}${row('New paying clients', s.newClients)}
    </table>
    <h3 style="margin:24px 0 8px">Accounts</h3><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${accounts || '<tr><td style="color:#777">No email accounts yet.</td></tr>'}</table>
    ${interested}${button('Open dashboard', `${appUrl()}/admin`)}`;
}

/** Job report.daily (19:00 Asia/Karachi) — snapshot + email to ADMIN_EMAIL. */
export async function sendDailyReport() {
  const stats = await computeDailyStats();
  let sent = false;
  if (adminEmail()) sent = await sendEmail({ to: adminEmail(), subject: `VELOX daily report — ${stats.date}`, html: layout(`Daily report — ${stats.date}`, reportHtml(stats)) });
  await DailyReport.updateOne({ date: stats.date }, { $set: { stats, ...(sent ? { sentAt: new Date() } : {}) } }, { upsert: true });
  return { date: stats.date, emailed: sent };
}

/** Job autopilot.run — when Autopilot is ON, press the three buttons for every active campaign. */
export async function runAutopilot() {
  const settings = await getSettings();
  if (!settings.autopilot) return { ran: false, note: 'Autopilot is off' };
  const campaigns = await Campaign.find({ active: true }).lean();
  for (const c of campaigns) {
    const campaignId = String(c._id);
    const foundToday = c.lastFoundAt && Date.now() - c.lastFoundAt.getTime() < 20 * 3600_000;
    if (!foundToday) await enqueue('leads.find', { campaignId }, { unique: true });
    // Staggered so each step sees the previous step's output.
    await enqueue('scan.city', { campaignId }, { unique: true, runAt: new Date(Date.now() + (foundToday ? 0 : 25) * 60_000) });
    await enqueue('outreach.queue', { campaignId }, { unique: true, runAt: new Date(Date.now() + (foundToday ? 10 : 45) * 60_000) });
  }
  return { ran: true, campaigns: campaigns.length };
}
