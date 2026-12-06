// The daily report (briefing 2.5): live on the dashboard, and emailed to Ahmed at 19:00 Asia/Karachi.
import { button, esc, layout, sendEmail } from '../email/resend';
import { adminEmail, adminTimezone, appUrl } from '../env';
import { Agency, DailyReport, EmailAccount, InboundReply, OutboundEmail, Prospect } from '../models/index';
import { dailyLimitFor, rampStage } from './accounts';
import { dateKeyIn, startOfDayIn } from './time';

export interface DailyStats {
  date: string;
  agenciesFound: number;
  researched: number;
  qualified: number;
  draftsWaiting: number;
  queued: number;
  emailsSent: number;
  followUpsSent: number;
  sentByAccount: Array<{ address: string; sent: number; limit: number; status: string; pausedReason?: string | null; stage: string }>;
  replies: Record<string, number>;
  repliesTotal: number;
  bounces: number;
  interested: Array<{ id: string; agency: string; from: string; summary: string; classification: string }>;
}

/** Numbers for "today" in the admin's time zone. */
export async function computeDailyStats(now = new Date()): Promise<DailyStats> {
  const tz = adminTimezone();
  const range = { $gte: startOfDayIn(tz, now), $lte: now };
  const sentFilter = { sentAt: range, status: { $in: ['sent', 'bounced'] } };

  const [agenciesFound, researched, qualified, draftsWaiting, queued, emailsSent, followUpsSent, bounces, accounts, replyAgg, interestedDocs, sentAgg] = await Promise.all([
    Agency.countDocuments({ createdAt: range }),
    Agency.countDocuments({ researchedAt: range }),
    Agency.countDocuments({ researchedAt: range, status: 'qualified' }),
    Prospect.countDocuments({ status: 'draft' }),
    OutboundEmail.countDocuments({ status: 'scheduled' }),
    OutboundEmail.countDocuments(sentFilter),
    OutboundEmail.countDocuments({ ...sentFilter, step: { $gt: 0 } }),
    InboundReply.countDocuments({ classification: 'bounce', createdAt: range }),
    EmailAccount.find({}).lean(),
    InboundReply.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: range, classification: { $ne: 'bounce' } } }, { $group: { _id: '$classification', n: { $sum: 1 } } }]),
    InboundReply.find({ createdAt: range, classification: { $in: ['interested', 'question'] } }).sort({ createdAt: -1 }).limit(25).lean(),
    OutboundEmail.aggregate<{ _id: unknown; n: number }>([{ $match: sentFilter }, { $group: { _id: '$emailAccountId', n: { $sum: 1 } } }]),
  ]);
  const sentMap = new Map(sentAgg.map((s) => [String(s._id), s.n]));
  const prospects = await Prospect.find({ _id: { $in: interestedDocs.map((r) => r.prospectId) } }).select('agencyId').lean();
  const agencies = await Agency.find({ _id: { $in: prospects.map((p) => p.agencyId) } }).select('name').lean();
  const nameByProspect = new Map(prospects.map((p) => [String(p._id), agencies.find((a) => String(a._id) === String(p.agencyId))?.name ?? '']));
  const replies: Record<string, number> = {};
  for (const r of replyAgg) replies[r._id] = r.n;

  return {
    date: dateKeyIn(tz, now),
    agenciesFound,
    researched,
    qualified,
    draftsWaiting,
    queued,
    emailsSent,
    followUpsSent,
    sentByAccount: accounts.map((a) => ({ address: a.address, sent: sentMap.get(String(a._id)) ?? 0, limit: dailyLimitFor(a.startedAt, now), status: a.status, pausedReason: a.pausedReason, stage: rampStage(a.startedAt, now) })),
    replies,
    repliesTotal: Object.values(replies).reduce((a, b) => a + b, 0),
    bounces,
    interested: interestedDocs.map((r) => ({ id: String(r._id), agency: nameByProspect.get(String(r.prospectId)) ?? '', from: r.fromAddress ?? '', summary: r.aiSummary ?? '', classification: r.classification })),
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
        .map((i) => `<li style="margin-bottom:8px"><a href="${appUrl()}/admin/inbox?reply=${i.id}" style="color:#8a6d2f;font-weight:700">${esc(i.agency || i.from)}</a>: ${esc(i.summary)}</li>`)
        .join('')}</ul>`
    : '<p style="color:#777">No interested replies today.</p>';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${row('Agencies found', s.agenciesFound)}${row('Researched', s.researched)}${row('Qualified', s.qualified)}
    ${row('Drafts waiting for you', s.draftsWaiting)}${row('Emails waiting to send', s.queued)}
    ${row('Emails sent', `${s.emailsSent} (${s.followUpsSent} follow-ups)`)}${row('Replies', `${s.repliesTotal} (${replyLine})`)}${row('Bounces', s.bounces)}
    </table>
    <h3 style="margin:24px 0 8px">Accounts</h3><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${accounts || '<tr><td style="color:#777">No email accounts yet.</td></tr>'}</table>
    ${interested}${button('Open dashboard', `${appUrl()}/admin`)}`;
}

/** Job report.daily: saves the day's numbers and emails them to ADMIN_EMAIL (needs RESEND_API_KEY). */
export async function sendDailyReport(now = new Date()) {
  const stats = await computeDailyStats(now);
  let sent = false;
  let error = '';
  try {
    if (adminEmail()) sent = await sendEmail({ to: adminEmail(), subject: `VELOX daily report: ${stats.date}`, html: layout(`Daily report: ${stats.date}`, reportHtml(stats)) });
  } catch (err) {
    error = (err as Error).message;
  }
  await DailyReport.updateOne({ date: stats.date }, { $set: { stats, ...(sent ? { sentAt: new Date() } : {}) } }, { upsert: true });
  return { date: stats.date, emailed: sent, ...(error ? { error } : {}) };
}
