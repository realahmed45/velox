import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

import os from 'node:os';
import cron from 'node-cron';
import { connectDb, disconnectDb } from '@velox/core/db';
import { adminTimezone } from '@velox/core/env';
import { claimNextJob, completeJob, enqueue, failJob, heartbeat, pruneOldJobs, unlockStaleJobs, type JobType } from '@velox/core/queue';
import { handlers } from './handlers';

const WORKER_ID = `${os.hostname()}-${process.pid}`;
const POLL_MS = 5_000;
const MAX_CONCURRENT = 3;

let running = 0;
let stopping = false;

async function runOne(): Promise<boolean> {
  const job = await claimNextJob(WORKER_ID);
  if (!job) return false;
  running++;
  const beat = setInterval(() => heartbeat(job._id).catch(() => {}), 60_000);
  const started = Date.now();
  (async () => {
    try {
      const handler = handlers[job.type as JobType];
      if (!handler) throw new Error(`No handler for job type "${job.type}"`);
      const result = await handler(job);
      await completeJob(job._id, result);
      if (job.type !== 'outreach.send' && job.type !== 'inbox.poll') {
        console.log(`[job] ${job.type} done in ${Date.now() - started}ms`, result ? JSON.stringify(result).slice(0, 300) : '');
      }
    } catch (err) {
      console.error(`[job] ${job.type} failed (attempt ${job.attempts}):`, err instanceof Error ? err.message : err);
      await failJob(job, err).catch(() => {});
    } finally {
      clearInterval(beat);
      running--;
    }
  })();
  return true;
}

async function loop() {
  while (!stopping) {
    try {
      let claimed = false;
      while (running < MAX_CONCURRENT && !stopping) {
        if (!(await runOne())) break;
        claimed = true;
      }
      if (!claimed) await new Promise((r) => setTimeout(r, POLL_MS));
      else await new Promise((r) => setTimeout(r, 250));
    } catch (err) {
      console.error('[worker] loop error:', err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

/** Recurring jobs. `unique` means a slow run is never stacked on top of itself. */
function schedule() {
  const every = (expr: string, type: JobType, timezone = 'UTC') =>
    cron.schedule(expr, () => void enqueue(type, {}, { unique: true, maxAttempts: 1 }).catch((e) => console.error(`[cron] ${type}:`, e.message)), { timezone });

  every('* * * * *', 'outreach.send'); // every minute
  every('7 * * * *', 'outreach.followups'); // hourly
  every('*/5 * * * *', 'inbox.poll'); // every 5 minutes
  every('0 6 * * 1', 'clients.weeklyScan'); // Mondays 06:00 UTC
  every('0 7 * * *', 'clients.monthlyReport'); // daily 07:00 UTC
  every('0 0 * * *', 'accounts.resetDaily', adminTimezone()); // midnight, admin timezone
  every('0 19 * * *', 'report.daily', 'Asia/Karachi'); // 19:00 Asia/Karachi
  every('15 */3 * * 1-5', 'autopilot.run'); // weekdays every 3h (no-op unless Autopilot is ON)

  cron.schedule('*/5 * * * *', () => void unlockStaleJobs().then((n) => n && console.log(`[worker] unlocked ${n} stale job(s)`)).catch(() => {}));
  cron.schedule('30 3 * * *', () => void pruneOldJobs().catch(() => {}));
}

async function main() {
  await connectDb();
  console.log(`[worker] ${WORKER_ID} connected. Polling every ${POLL_MS / 1000}s, up to ${MAX_CONCURRENT} jobs at once.`);
  await unlockStaleJobs();
  schedule();
  await loop();
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[worker] ${signal} received, finishing ${running} running job(s)…`);
  const deadline = Date.now() + 25_000;
  while (running > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 500));
  await disconnectDb().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (err) => console.error('[worker] unhandled rejection:', err));

main().catch((err) => {
  console.error('[worker] fatal:', err);
  process.exit(1);
});
