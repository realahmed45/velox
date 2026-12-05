import { importData } from '@velox/core/data/import';
import type { JobDoc } from '@velox/core/models';
import type { JobType } from '@velox/core/queue';

type Handler = (job: JobDoc) => Promise<unknown>;

// Handlers are added phase by phase (research → writer → sending). Phase 1 has the two below.
export const handlers: Record<JobType, Handler> = {
  'test.echo': async (job) => ({ echoed: job.payload ?? {}, at: new Date().toISOString() }),
  /** Loads data/agencies_tools.csv and data/opensource_replacements.csv into the database. */
  'data.import': async () => {
    const result = await importData();
    const missing = [result.tools, result.replacements].filter((r) => !r.found).map((r) => r.file);
    if (missing.length) throw new Error(`Not found in the data folder: ${missing.join(' and ')}. Add the file(s) and try again, or upload them on the Price data page.`);
    return result;
  },
};
