import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

import http from 'node:http';
import os from 'node:os';
import cron from 'node-cron';
import { connectDb, disconnectDb } from '@velox/core/db';
import { adminTimezone } from '@velox/core/env';
import { claimNextJob, completeJob, enqueue, failJob, heartbeat, pruneOldJobs, releaseJobsOfDeadWorkers, unlockStaleJobs, type JobType } from '@velox/core/queue';
import { closeBrowser } from '@velox/core/research/website';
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
      {
        // The every-minute send check is only worth a log line when it did something.
        const quiet = job.type === 'outreach.send' && !(result as { sent?: number; cancelled?: number })?.sent && !(result as { cancelled?: number })?.cancelled;
        if (!quiet) console.log(`[job] ${job.type} done in ${Date.now() - started}ms`, result ? JSON.stringify(result).slice(0, 300) : '');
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

  // Autopilot (only acts when switched on): find, research, draft, queue.
  every('*/10 * * * *', 'autopilot.tick');
  // These always run. Sending obeys the pause-all switch and every rule in outreach/sender.ts.
  every('* * * * *', 'outreach.send');
  every('7 * * * *', 'outreach.followups');
  every('*/5 * * * *', 'inbox.poll');
  every('0 19 * * *', 'report.daily', adminTimezone());

  cron.schedule('*/5 * * * *', () => void unlockStaleJobs().then((n) => n && console.log(`[worker] unlocked ${n} stale job(s)`)).catch(() => {}));
  cron.schedule('30 * * * *', () => void pruneOldJobs().catch(() => {}));
}

/**
 * When the host gives us a PORT (Render runs this as a web service), answer on it so the host sees the
 * process as alive. It serves nothing else.
 */
function startHealthServer() {
  const port = Number(process.env.PORT);
  if (!port) return;
  http
    .createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'velox-worker', runningJobs: running }));
    })
    .listen(port, '0.0.0.0', () => console.log(`[worker] health check on port ${port}`));
}

async function main() {
  startHealthServer();
  await connectDb();
  console.log(`[worker] ${WORKER_ID} connected. Polling every ${POLL_MS / 1000}s, up to ${MAX_CONCURRENT} jobs at once.`);
  await unlockStaleJobs();
  const released = await releaseJobsOfDeadWorkers(os.hostname(), WORKER_ID);
  if (released) console.log(`[worker] put ${released} job(s) of an earlier worker process back in the queue`);
  schedule();
  await loop();
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[worker] ${signal} received, finishing ${running} running job(s)…`);
  const deadline = Date.now() + 25_000;
  while (running > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 500));
  await closeBrowser().catch(() => {});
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
