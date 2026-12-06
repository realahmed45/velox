import { Job } from '@velox/core/models';
import { enqueue } from '@velox/core/queue';
import { z } from 'zod';
import { body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({ type: z.enum(['test.echo', 'data.import', 'autopilot.tick', 'report.daily', 'outreach.followups', 'inbox.poll']) });

/** Recent jobs for the live panel on the Today page. */
export const GET = route(async () => {
  await requireAdmin();
  const [jobs, lastTick, researchWaiting, researchRunning] = await Promise.all([
    // Running jobs first, then the most recent.
    Job.find({ type: { $nin: ['autopilot.tick', 'outreach.send', 'inbox.poll', 'outreach.followups'] } }).sort({ createdAt: -1 }).limit(15).lean(),
    Job.findOne({ lockedBy: { $ne: null } }).sort({ updatedAt: -1 }).select('updatedAt').lean(),
    Job.countDocuments({ type: 'research.agency', status: 'pending' }),
    Job.find({ type: 'research.agency', status: 'running' }).select('progress').lean(),
  ]);
  return {
    workerLastSeen: lastTick?.updatedAt ?? null,
    research: { waiting: researchWaiting, running: researchRunning.map((j) => j.progress || 'starting…') },
    jobs: jobs.map((j) => ({
      id: String(j._id),
      type: j.type,
      status: j.status,
      progress: j.progress ?? '',
      result: j.result ?? null,
      lastError: j.lastError ?? null,
      attempts: j.attempts,
      createdAt: j.createdAt,
      finishedAt: j.finishedAt ?? null,
    })),
  };
});

export const POST = route(async (req) => {
  await requireAdmin();
  const { type } = await body(req, schema);
  const payload = type === 'test.echo' ? { message: `Test job queued at ${new Date().toISOString()}` } : {};
  const job = await enqueue(type, payload, { unique: type !== 'test.echo', maxAttempts: 1 });
  return { ok: true, jobId: job ? String(job._id) : null };
});
