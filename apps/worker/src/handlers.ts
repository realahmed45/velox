import { enrichBusiness } from '@velox/core/enrich/business';
import type { ClaimedJob } from '@velox/core/queue';
import { runSearch } from '@velox/core/search';

type Handler = (job: ClaimedJob) => Promise<unknown>;

export const handlers: Record<string, Handler> = {
  'test.echo': async (job) => ({ echo: job.payload }),
  'search.run': (job) => runSearch(String(job.payload.searchId)),
  'enrich.business': (job) => enrichBusiness(String(job.payload.businessId), Number(job.payload.level ?? 1)),
};
