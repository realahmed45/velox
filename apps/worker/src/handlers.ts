import { PLANS } from '@velox/core/config/pricing';
import { generateKit } from '@velox/core/delivery/kit';
import { afterClientScan, buildMonthlyReportData, queueDueMonthlyReports, queueWeeklyScans, resetRecurringTasks } from '@velox/core/delivery/clients';
import { button, esc, layout, notifyAdmin, sendEmail } from '@velox/core/email/resend';
import { appUrl, env } from '@velox/core/env';
import { Business, Client, Lead, Report, Scan, Task, type BusinessDoc, type JobDoc, type ScanDoc } from '@velox/core/models';
import { runAutopilot, sendDailyReport } from '@velox/core/outreach/dailyReport';
import { pollAllInboxes } from '@velox/core/outreach/inbox';
import { findLeads, scanCampaign } from '@velox/core/outreach/leads';
import { processSendQueue, queueCampaign, resetDailyCounters, scheduleFollowUps } from '@velox/core/outreach/sender';
import { enqueue, setJobProgress, type JobType } from '@velox/core/queue';
import { runScan } from '@velox/core/scanner/run';
import { renderMonthlyReport } from './pdf/monthlyReport';
import { renderScanReport } from './pdf/scanReport';

type Handler = (job: JobDoc) => Promise<unknown>;
const progressFor = (job: JobDoc) => (message: string) => setJobProgress(job._id, message);
const need = (job: JobDoc, key: string): string => {
  const v = job.payload?.[key];
  if (typeof v !== 'string' || !v) throw new Error(`Job ${job.type} is missing payload.${key}`);
  return v;
};
const calLine = () => (env('CAL_BOOKING_URL') ? `<p>Want to talk it through? <a href="${esc(env('CAL_BOOKING_URL'))}" style="color:#8a6d2f">Book a short call</a>.</p>` : '');

async function saveReport(input: { clientId?: unknown; scanId?: unknown; kind: 'monthly' | 'audit' | 'free_scan'; title: string; pdf: Buffer; extra?: Record<string, unknown> }) {
  const report = await Report.create({ clientId: input.clientId, scanId: input.scanId, kind: input.kind, title: input.title, pdfData: input.pdf, ...input.extra });
  report.pdfUrl = `/api/reports/${report._id}/pdf`;
  await report.save();
  return report;
}

export const handlers: Record<JobType, Handler> = {
  'test.echo': async (job) => ({ echoed: job.payload ?? {}, at: new Date().toISOString() }),

  // ── Scanner ────────────────────────────────────────────────────────────────
  'scan.run': async (job) => {
    const scan = (await runScan(need(job, 'scanId'))) as ScanDoc & { previousScore?: number | null };
    const clientId = job.payload?.clientId as string | undefined;
    if (clientId) {
      await afterClientScan(clientId, scan.score, scan.previousScore);
      if (scan.type === 'audit') {
        await Task.updateOne({ clientId, templateKey: 'baseline-audit', status: { $in: ['todo', 'in_progress'] } }, { $set: { status: 'in_progress', notes: `Automatic scan finished: score ${scan.score}. Add the Copilot / Meta AI spot-checks, then mark done.` } });
        const client = await Client.findById(clientId).lean();
        if (client?.plan === 'audit') await enqueue('report.audit', { clientId }, { unique: true });
        // Subscribers: write their ready-made kit as soon as the baseline scan is in.
        else if (client) await enqueue('delivery.kit', { clientId }, { unique: true });
      }
    }
    return { score: scan.score, mentions: scan.mentions, total: scan.total, costUsd: Math.round(scan.costUsd * 1000) / 1000 };
  },
  'scan.city': (job) => scanCampaign(need(job, 'campaignId'), progressFor(job)),

  // ── Outreach ───────────────────────────────────────────────────────────────
  'leads.find': (job) => findLeads(need(job, 'campaignId'), progressFor(job)),
  'outreach.queue': (job) => queueCampaign(need(job, 'campaignId'), progressFor(job)),
  'outreach.send': () => processSendQueue(),
  'outreach.followups': () => scheduleFollowUps(),
  'inbox.poll': () => pollAllInboxes(),
  'accounts.resetDaily': () => resetDailyCounters(),
  'report.daily': () => sendDailyReport(),
  'autopilot.run': () => runAutopilot(),

  // ── Delivery ───────────────────────────────────────────────────────────────
  'clients.weeklyScan': () => queueWeeklyScans(),
  'clients.monthlyReport': () => queueDueMonthlyReports(),

  /** Free scan → PDF report emailed to the lead (Section 7.3 step 5). */
  'report.freeScan': async (job) => {
    const lead = await Lead.findById(need(job, 'leadId'));
    if (!lead) throw new Error('Lead not found');
    if (lead.reportSentAt) return { skipped: 'already sent' };
    const scan = (await Scan.findById(lead.scanId).lean()) as ScanDoc | null;
    const business = scan ? ((await Business.findById(scan.businessId).lean()) as BusinessDoc | null) : null;
    if (!scan || !business) throw new Error('Scan or business missing for lead');
    const pdf = await renderScanReport({ scan, business, kind: 'free' });
    const audit = PLANS.audit;
    const sent = await sendEmail({
      to: lead.email,
      subject: `Your AI visibility report: ${business.name} scored ${scan.score}/100`,
      html: layout(
        `${business.name}: ${scan.score}/100 AI visibility`,
        `<p>Hi ${esc(lead.name || 'there')},</p>
         <p>We asked ${scan.engines.length} AI tools ${scan.queries.length} buyer questions about a ${esc(business.niche)} in ${esc(business.city)}. <strong>${esc(business.name)}</strong> was mentioned in <strong>${scan.mentions} of ${scan.total}</strong> answers.</p>
         <p>Your full report is attached as a PDF.</p>
         <p><strong>Want the full picture?</strong> The ${esc(audit.name)} ($${audit.priceUsd}, one-time) tests 30 buyer questions across every AI tool we track and gives you a prioritised fix list and a 15-minute walkthrough video.</p>
         ${button(`Get the $${audit.priceUsd} audit`, `${appUrl()}/pricing?scan=${scan._id}`)}${calLine()}
         <p style="color:#777;font-size:13px">You are receiving this because you asked for this report on ${esc(appUrl().replace(/^https?:\/\//, ''))}.</p>`,
      ),
      attachments: [{ filename: 'velox-ai-visibility-report.pdf', content: pdf }],
    });
    if (sent) {
      lead.reportSentAt = new Date();
      await lead.save();
    }
    await notifyAdmin(`New website lead: ${business.name} (${scan.score}/100)`, `<p><strong>${esc(lead.name ?? '')}</strong> &lt;${esc(lead.email)}&gt; ran a free scan for <strong>${esc(business.name)}</strong> (${esc(business.niche)}, ${esc(business.city)}) and asked for the report.</p>${button('Open leads', `${appUrl()}/admin/leads`)}`);
    return { emailed: sent, to: lead.email };
  },

  /** PDF copy of a personal report page (linked from the page as "Download PDF"). Made once per scan. */
  'report.prospect': async (job) => {
    const scanId = need(job, 'scanId');
    if (await Report.exists({ scanId, kind: 'free_scan' })) return { skipped: 'already made' };
    const scan = (await Scan.findById(scanId).lean()) as ScanDoc | null;
    const business = scan ? ((await Business.findById(scan.businessId).lean()) as BusinessDoc | null) : null;
    if (!scan || !business || scan.status !== 'done') throw new Error('No finished scan for this report');
    const pdf = await renderScanReport({ scan, business, kind: 'free' });
    const report = await saveReport({ scanId: scan._id, kind: 'free_scan', title: `AI Visibility Report — ${business.name}`, pdf, extra: { scoreEnd: scan.score } });
    return { reportId: String(report._id) };
  },

  /** Automatic delivery: writes the ready-made material for the client's tasks and emails them. */
  'delivery.kit': (job) => generateKit(need(job, 'clientId'), { recurringOnly: job.payload?.recurringOnly === true }),

  /** Audit deliverable: PDF with the prioritised fix list, saved to the portal and emailed. */
  'report.audit': async (job) => {
    const client = await Client.findById(need(job, 'clientId')).lean();
    if (!client?.businessId) throw new Error('Client has no business yet (onboarding not completed)');
    const business = (await Business.findById(client.businessId).lean()) as BusinessDoc | null;
    const scan = (await Scan.findOne({ businessId: client.businessId, status: 'done', type: { $in: ['audit', 'weekly', 'manual'] } }).sort({ createdAt: -1 }).lean()) as ScanDoc | null;
    if (!business || !scan) throw new Error('No finished audit scan for this client yet');
    const pdf = await renderScanReport({ scan, business, kind: 'audit' });
    const report = await saveReport({ clientId: client._id, scanId: scan._id, kind: 'audit', title: `AI Visibility Audit — ${business.name}`, pdf, extra: { scoreEnd: scan.score, periodEnd: new Date() } });
    const sent = await sendEmail({
      to: client.email,
      subject: `Your AI Visibility Audit: ${business.name}`,
      html: layout(
        'Your AI Visibility Audit is ready',
        `<p>Your audit for <strong>${esc(business.name)}</strong> is attached and saved in your portal.</p>
         <p>Score: <strong>${scan.score}/100</strong> (mentioned in ${scan.mentions} of ${scan.total} AI answers). The PDF includes the competitor breakdown and your prioritised fix list. Your walkthrough video will follow.</p>
         ${button('Open my portal', `${appUrl()}/portal`)}${calLine()}`,
      ),
      attachments: [{ filename: 'velox-ai-visibility-audit.pdf', content: pdf }],
    });
    if (sent) await Report.updateOne({ _id: report._id }, { $set: { sentAt: new Date() } });
    await Task.updateOne({ clientId: client._id, templateKey: 'audit-fix-list' }, { $set: { status: 'done', completedAt: new Date(), proofUrl: report.pdfUrl } });
    return { reportId: String(report._id), emailed: sent };
  },

  /** Monthly report (Section 9.4): PDF → Report → portal + email. Also used for "generate on demand". */
  'report.monthly': async (job) => {
    const data = await buildMonthlyReportData(need(job, 'clientId'));
    const name = data.business?.name ?? data.client.email;
    const pdf = await renderMonthlyReport(data);
    const report = await saveReport({
      clientId: data.client._id,
      kind: 'monthly',
      title: `Monthly report — ${data.periodEnd.toISOString().slice(0, 10)}`,
      pdf,
      extra: { periodStart: data.periodStart, periodEnd: data.periodEnd, scoreStart: data.scoreStart, scoreEnd: data.scoreEnd, tasksCompleted: data.completed.map((t) => t.id) },
    });
    const change = data.scoreStart != null && data.scoreEnd != null ? data.scoreEnd - data.scoreStart : null;
    const sent = await sendEmail({
      to: data.client.email,
      subject: `Your VELOX monthly report: ${name}`,
      html: layout(
        'Your monthly AI visibility report',
        `<p>Your report for <strong>${esc(name)}</strong> is attached and saved in your portal.</p>
         <p>AI visibility score: <strong>${data.scoreEnd ?? 'n/a'}/100</strong>${change != null ? ` (${change >= 0 ? '+' : ''}${change} since the start of the period)` : ''}. Tasks completed this month: <strong>${data.completed.length}</strong>.</p>
         ${button('Open my portal', `${appUrl()}/portal`)}`,
      ),
      attachments: [{ filename: 'velox-monthly-report.pdf', content: pdf }],
    });
    if (sent) await Report.updateOne({ _id: report._id }, { $set: { sentAt: new Date() } });
    await resetRecurringTasks(String(data.client._id), new Date(Date.now() + 30 * 864e5));
    // Next month's content pages and listing targets.
    if (data.client.plan === 'growth') await enqueue('delivery.kit', { clientId: String(data.client._id), recurringOnly: true }, { unique: true });
    return { reportId: String(report._id), emailed: sent };
  },
};
