import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

import http from 'node:http';
import { prisma } from '@velox/core/db';
import { claimNextJob, completeJob, failJob, pruneOldJobs, unlockStaleJobs } from '@velox/core/queue';
import { handlers } from './handlers';

const POLL_MS = 3_000;
const MAX_CONCURRENT = 5;

let running = 0;
let stopping = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Claims one job and runs it in the background. Returns false when the queue is empty. */
async function runOne(): Promise<boolean> {
  const job = await claimNextJob();
  if (!job) return false;
  running++;
  const started = Date.now();
  void (async () => {
    try {
      const handler = handlers[job.type];
      if (!handler) throw new Error(`No handler for job type "${job.type}"`);
      const result = await handler(job);
      await completeJob(job.id, result);
      console.log(`[job] ${job.type} done in ${Date.now() - started}ms`);
    } catch (err) {
      console.error(`[job] ${job.type} failed (try ${job.attempts} of ${job.maxTries}):`, err instanceof Error ? err.message : err);
      await failJob(job, err).catch(() => {});
    } finally {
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
      await sleep(claimed ? 200 : POLL_MS);
    } catch (err) {
      console.error('[worker] loop error:', err instanceof Error ? err.message : err);
      await sleep(POLL_MS);
    }
  }
}

/** When the host gives us a PORT (a worker run as its own web service), answer on it so the host sees us alive. */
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
  await prisma.$connect();
  console.log(`[worker] connected. Checking for jobs every ${POLL_MS / 1000}s, up to ${MAX_CONCURRENT} at once.`);
  const tidy = async () => {
    const unlocked = await unlockStaleJobs();
    if (unlocked) console.log(`[worker] put ${unlocked} stuck job(s) back in the queue`);
    await pruneOldJobs();
  };
  await tidy();
  setInterval(() => void tidy().catch(() => {}), 5 * 60_000).unref();
  await loop();
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[worker] ${signal} received, finishing ${running} running job(s)…`);
  const deadline = Date.now() + 25_000;
  while (running > 0 && Date.now() < deadline) await sleep(500);
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (err) => console.error('[worker] unhandled rejection:', err));

main().catch((err) => {
  console.error('[worker] fatal:', err);
  process.exit(1);
});
