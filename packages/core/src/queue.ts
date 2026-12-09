// Job queue kept in Postgres (the "Job" table). A worker claims one job at a time with a row lock
// (FOR UPDATE SKIP LOCKED), so two workers never run the same job. No Redis.
import type { Prisma } from '@prisma/client';
import { prisma } from './db';

export type JobType = 'test.echo' | 'search.run' | 'enrich.business';

export interface ClaimedJob {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  maxTries: number;
}

type Db = Prisma.TransactionClient | typeof prisma;

export async function enqueue(
  type: JobType,
  payload: Record<string, unknown> = {},
  opts: { runAt?: Date; maxTries?: number } = {},
  db: Db = prisma,
) {
  return db.job.create({
    data: { type, payload: payload as Prisma.InputJsonObject, runAt: opts.runAt, maxTries: opts.maxTries },
  });
}

/** Takes the oldest job that is due and marks it running. Returns null when there is nothing to do. */
export async function claimNextJob(): Promise<ClaimedJob | null> {
  const rows = await prisma.$queryRaw<ClaimedJob[]>`
    UPDATE "Job"
    SET status = 'running', "lockedAt" = now(), attempts = attempts + 1
    WHERE id = (
      SELECT id FROM "Job"
      WHERE status = 'pending' AND "runAt" <= now()
      ORDER BY "runAt"
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, type, payload, attempts, "maxTries"`;
  return rows[0] ?? null;
}

export async function completeJob(id: string, result?: unknown) {
  await prisma.job.update({
    where: { id },
    data: {
      status: 'done',
      doneAt: new Date(),
      lockedAt: null,
      lastError: null,
      result: result === undefined ? undefined : (JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue),
    },
  });
}

/** Retries later (30 s, 1 min, 2 min, ...) until the job has used all its tries, then marks it failed. */
export async function failJob(job: ClaimedJob, err: unknown) {
  const lastError = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
  const giveUp = job.attempts >= job.maxTries;
  await prisma.job.update({
    where: { id: job.id },
    data: giveUp
      ? { status: 'failed', lockedAt: null, lastError, doneAt: new Date() }
      : {
          status: 'pending',
          lockedAt: null,
          lastError,
          runAt: new Date(Date.now() + 30_000 * 2 ** (job.attempts - 1)),
        },
  });
}

/** A job still marked running after 10 minutes belonged to a worker that died. Put it back. */
export async function unlockStaleJobs(olderThanMs = 10 * 60_000): Promise<number> {
  const { count } = await prisma.job.updateMany({
    where: { status: 'running', lockedAt: { lt: new Date(Date.now() - olderThanMs) } },
    data: { status: 'pending', lockedAt: null },
  });
  return count;
}

export async function pruneOldJobs(days = 7): Promise<number> {
  const { count } = await prisma.job.deleteMany({
    where: { status: 'done', doneAt: { lt: new Date(Date.now() - days * 86_400_000) } },
  });
  return count;
}
