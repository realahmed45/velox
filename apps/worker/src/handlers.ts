import { prisma } from '@velox/core/db';
import type { ClaimedJob } from '@velox/core/queue';

type Handler = (job: ClaimedJob) => Promise<unknown>;

export const handlers: Record<string, Handler> = {
  'test.echo': async (job) => ({ echo: job.payload }),

  // Phase 1 placeholder. Phase 2 replaces this with the Google Places search (CLAUDE.md section 5).
  'search.run': async (job) => {
    const searchId = String(job.payload.searchId);
    await prisma.search.update({
      where: { id: searchId },
      data: { status: 'done', resultCount: 0, error: 'Google Places is not connected yet (Phase 2).' },
    });
    return { searchId, results: 0 };
  },
};
