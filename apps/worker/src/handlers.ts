import { importData } from '@velox/core/data/import';
import type { JobDoc } from '@velox/core/models';
import { setJobProgress, type JobType } from '@velox/core/queue';
import { autopilotTick } from '@velox/core/research/autopilot';
import { findAgencies } from '@velox/core/research/leads';
import { researchAgency } from '@velox/core/research/research';
import { withTimeout } from '@velox/core/research/website';
import { RESEARCH } from '@velox/core/config';
import { Agency } from '@velox/core/models';
import { createLimiter } from '@velox/core/http';

type Handler = (job: JobDoc) => Promise<unknown>;

// One headless browser is shared; two agencies at a time keeps memory use modest.
const researchSlots = createLimiter(2);

// Handlers are added phase by phase (research → writer → sending).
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
};
