import { importData } from '@velox/core/data/import';
import type { JobDoc } from '@velox/core/models';
import { setJobProgress, type JobType } from '@velox/core/queue';
import { autopilotTick } from '@velox/core/research/autopilot';
import { findAgencies } from '@velox/core/research/leads';
import { researchAgency } from '@velox/core/research/research';
import { withTimeout } from '@velox/core/research/website';
import { RESEARCH } from '@velox/core/config';
import { Agency, EstimatePdf, Prospect } from '@velox/core/models';
import { sendDailyReport } from '@velox/core/outreach/dailyReport';
import { loadProspect } from '@velox/core/outreach/facts';
import { pollAllInboxes } from '@velox/core/outreach/inbox';
import { processSendQueue, queueApproved, scheduleFollowUps } from '@velox/core/outreach/sender';
import { draftProspect } from '@velox/core/outreach/writer';
import { renderEstimate } from './pdf/estimate';
import { createLimiter } from '@velox/core/http';

type Handler = (job: JobDoc) => Promise<unknown>;

// One headless browser is shared; two agencies at a time keeps memory use modest.
const researchSlots = createLimiter(2);

export const handlers: Record<JobType, Handler> = {
  'test.echo': async (job) => ({ echoed: job.payload ?? {}, at: new Date().toISOString() }),
  /** Loads data/agencies_tools.csv and data/opensource_replacements.csv into the database. */
  'data.import': async () => {
    const result = await importData();
    const missing = [result.tools, result.replacements].filter((r) => !r.found).map((r) => r.file);
    if (missing.length) throw new Error(`Not found in the data folder: ${missing.join(' and ')}. Add the file(s) and try again, or upload them on the Price data page.`);
    return result;
  },
  /** One Google Places search ("marketing agency in Leeds") for a campaign. */
  'leads.find': async (job) => {
    const { campaignId, city, query } = job.payload as { campaignId: string; city?: string; query?: string };
    await setJobProgress(job._id, `Searching ${query ?? 'agencies'} in ${city ?? 'the next city'}`);
    return findAgencies(campaignId, city && query ? { city, query } : undefined);
  },
  /** Full research of one agency: DNS, website, headcount, tools, estimate, qualify. */
  'research.agency': (job) =>
    researchSlots(() => {
      let last = 0;
      const work = researchAgency(job.payload.agencyId, {
        onProgress: (text) => {
          // At most one progress write every two seconds.
          if (Date.now() - last < 2000) return;
          last = Date.now();
          void setJobProgress(job._id, text).catch(() => {});
        },
      });
      return withTimeout(work, RESEARCH.agencyTimeoutMs, 'Researching this agency').catch(async (err) => {
        // Never leave an agency stuck on "researching".
        await Agency.updateOne({ _id: job.payload.agencyId, status: 'researching' }, { $set: { status: 'failed', researchError: (err as Error).message.slice(0, 300) } }).catch(() => {});
        throw err;
      });
    }),
  'autopilot.tick': () => autopilotTick(),
  /** Writes the first email for one qualified prospect and stores it as a draft. */
  'writer.draft': (job) => draftProspect(job.payload.prospectId),
  /** Makes the one-page PDF estimate and stores it for Ahmed to read. It is never sent from here. */
  'estimate.pdf': async (job) => {
    const { prospect, agency, estimate, detections } = await loadProspect(job.payload.prospectId);
    if (!estimate) throw new Error('No cost estimate yet (the agency needs a headcount first)');
    const pdf = await renderEstimate({ agency, estimate, detections });
    const fileName = `velox-estimate-${agency.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'agency'}.pdf`;
    await EstimatePdf.updateOne({ prospectId: prospect._id }, { $set: { pdfData: pdf, fileName } }, { upsert: true });
    await Prospect.updateOne({ _id: prospect._id }, { $set: { estimatePdfAt: new Date() } });
    return { agency: agency.name, bytes: pdf.length };
  },
  'outreach.queue': () => queueApproved(),
  'outreach.send': () => processSendQueue(),
  'outreach.followups': () => scheduleFollowUps(),
  'inbox.poll': () => pollAllInboxes(),
  'report.daily': () => sendDailyReport(),
};
