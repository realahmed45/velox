import { Campaign, Job } from '@velox/core/models';
import { enqueue } from '@velox/core/queue';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const NOISY = ['outreach.send', 'inbox.poll', 'outreach.followups', 'accounts.resetDaily'];
const NEEDS_CAMPAIGN = ['leads.find', 'scan.city', 'outreach.queue'];

const schema = z.object({
  type: z.enum(['leads.find', 'scan.city', 'outreach.queue', 'test.echo', 'report.daily', 'autopilot.run']),
  campaignId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
});

/** Recent jobs for the live progress panel. Background ticks are hidden unless they are running or failed. */
export const GET = route(async () => {
  await requireAdmin();
  const [jobs, lastTick] = await Promise.all([
    Job.find({ $or: [{ type: { $nin: NOISY } }, { status: { $in: ['running', 'failed'] } }] })
      .sort({ createdAt: -1 })
      .limit(15)
      .lean(),
    Job.findOne({ lockedBy: { $ne: null } }).sort({ updatedAt: -1 }).select('updatedAt').lean(),
  ]);
  return {
    workerLastSeen: lastTick?.updatedAt ?? null,
    jobs: jobs.map((j) => ({
      id: String(j._id),
      type: j.type,
      status: j.status,
      progress: j.progress ?? '',
      result: j.result ?? null,
      lastError: j.lastError ?? null,
      attempts: j.attempts,
      campaignId: j.payload?.campaignId ?? null,
      createdAt: j.createdAt,
      finishedAt: j.finishedAt ?? null,
    })),
  };
});

export const POST = route(async (req) => {
  await requireAdmin();
  const { type, campaignId } = await body(req, schema);
  let payload: Record<string, unknown> = {};
  if (NEEDS_CAMPAIGN.includes(type)) {
    if (!campaignId) throw new ApiError(400, 'Pick a campaign first');
    if (!(await Campaign.exists({ _id: campaignId }))) throw new ApiError(404, 'Campaign not found');
    payload = { campaignId };
  } else if (type === 'test.echo') {
    payload = { message: `Test job queued at ${new Date().toISOString()}` };
  }
  const job = await enqueue(type, payload, { unique: type !== 'test.echo' });
  return { ok: true, jobId: job ? String(job._id) : null };
});
