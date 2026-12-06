import { Job, type JobDoc } from './models';

// Job types by phase. 1: test job, price-data import. 2: research. 3: email drafts, PDF estimate. 4: sending, inbox, report.
export type JobType =
  | 'test.echo'
  | 'data.import'
  | 'leads.find'
  | 'research.agency'
  | 'autopilot.tick'
  | 'writer.draft'
  | 'estimate.pdf'
  | 'outreach.queue'
  | 'outreach.send'
  | 'outreach.followups'
  | 'inbox.poll'
  | 'report.daily';

const STALE_LOCK_MS = 10 * 60 * 1000;

export async function enqueue(
  type: JobType,
  payload: Record<string, unknown> = {},
  opts: { runAt?: Date; unique?: boolean; maxAttempts?: number } = {},
): Promise<JobDoc | null> {
  if (opts.unique) {
    // Skip if an identical job is already waiting or running (used for recurring + button jobs).
    const existing = await Job.findOne({ type, status: { $in: ['pending', 'running'] }, payload }).lean();
    if (existing) return existing as JobDoc;
  }
  const job = await Job.create({ type, payload, runAt: opts.runAt ?? new Date(), maxAttempts: opts.maxAttempts ?? 3 });
  return job.toObject() as JobDoc;
}

/** Atomically locks one due job. */
export async function claimNextJob(workerId: string): Promise<JobDoc | null> {
  return (await Job.findOneAndUpdate(
    { status: 'pending', runAt: { $lte: new Date() } },
    { $set: { status: 'running', lockedAt: new Date(), lockedBy: workerId }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, new: true },
  ).lean()) as JobDoc | null;
}

export async function heartbeat(jobId: unknown): Promise<void> {
  await Job.updateOne({ _id: jobId, status: 'running' }, { $set: { lockedAt: new Date() } });
}

export async function setJobProgress(jobId: unknown, progress: string): Promise<void> {
  await Job.updateOne({ _id: jobId }, { $set: { progress, lockedAt: new Date() } });
}

export async function completeJob(jobId: unknown, result?: unknown): Promise<void> {
  await Job.updateOne({ _id: jobId }, { $set: { status: 'done', finishedAt: new Date(), result: result ?? null } });
}

export async function failJob(job: JobDoc, err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  const attempts = job.attempts ?? 1;
  if (attempts < (job.maxAttempts ?? 3)) {
    const backoffMs = 30_000 * 2 ** (attempts - 1); // 30s, 60s, 120s…
    await Job.updateOne(
      { _id: job._id },
      { $set: { status: 'pending', runAt: new Date(Date.now() + backoffMs), lastError: message, lockedAt: null, lockedBy: null } },
    );
  } else {
    await Job.updateOne({ _id: job._id }, { $set: { status: 'failed', finishedAt: new Date(), lastError: message } });
  }
}

/** Crash recovery: jobs "running" with no heartbeat for 10 minutes go back to pending (or fail). */
export async function unlockStaleJobs(): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_LOCK_MS);
  const stale = await Job.find({ status: 'running', lockedAt: { $lt: cutoff } }).lean();
  for (const job of stale) await failJob(job as JobDoc, new Error('Worker lock expired (crash recovery)'));
  return stale.length;
}

/** On start-up: jobs left "running" by an earlier worker process on this same machine can never finish. */
export async function releaseJobsOfDeadWorkers(hostname: string, currentWorkerId: string): Promise<number> {
  const running = await Job.find({ status: 'running', lockedBy: { $ne: currentWorkerId } }).lean();
  const orphans = running.filter((j) => (j.lockedBy ?? '').startsWith(`${hostname}-`));
  for (const job of orphans) await failJob(job as JobDoc, new Error('Worker restarted while this job was running'));
  return orphans.length;
}

/** Keep the collection small: drop finished jobs older than 14 days. */
export async function pruneOldJobs(): Promise<void> {
  await Job.deleteMany({ status: { $in: ['done', 'failed'] }, updatedAt: { $lt: new Date(Date.now() - 14 * 864e5) } });
  // The timers that run every few minutes would otherwise leave thousands of rows a day.
  await Job.deleteMany({ type: { $in: ['outreach.send', 'inbox.poll', 'autopilot.tick', 'outreach.followups'] }, status: 'done', updatedAt: { $lt: new Date(Date.now() - 864e5) } });
}
