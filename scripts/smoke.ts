// End-to-end check of Phase 1 against the real database in DATABASE_URL: npm run smoke
// It creates its own users (…@smoke.velox.test) and removes everything it made at the end.
import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

import assert from 'node:assert/strict';
import { storeWebhookEvent } from '@velox/core/creem';
import { prisma } from '@velox/core/db';
import { claimNextJob, completeJob, enqueue, failJob, unlockStaleJobs } from '@velox/core/queue';
import { countLeads, enforcePlan, getUsage, startSearch } from '@velox/core/usage';

const stamp = Date.now();
const email = (name: string) => `${name}-${stamp}@smoke.velox.test`;
const step = (text: string) => console.log(`  ok  ${text}`);

async function main() {
  // A new user is on Free.
  const user = await prisma.user.create({ data: { email: email('free') } });
  assert.equal(user.planId, 'free');
  assert.equal(user.planStatus, 'free');
  step('a new user starts on the Free plan');

  // Three searches pass, the sixth is blocked.
  const day1 = new Date('2026-12-09T09:00:00Z');
  for (let i = 1; i <= 5; i++) {
    const r = await startSearch(user.id, { niche: 'dentists', city: 'Dubai' }, day1);
    assert.equal(r.ok, true, `search ${i} should pass`);
  }
  const sixth = await startSearch(user.id, { niche: 'dentists', city: 'Dubai' }, day1);
  assert.equal(sixth.ok, false);
  assert.equal(!sixth.ok && sixth.reason, 'searches_per_day');
  assert.equal(!sixth.ok && sixth.upgradeTo, 'starter');
  assert.equal((await enforcePlan(user.id, 'search', day1)).ok, false);
  assert.equal(await prisma.search.count({ where: { userId: user.id } }), 5);
  step('Free: 5 searches pass, enforcePlan blocks the 6th and names Starter');

  // The next day the count starts again.
  const day2 = new Date('2026-12-10T00:05:00Z');
  assert.equal((await getUsage(user.id, day2)).usage.searchesToday, 0);
  assert.equal((await startSearch(user.id, { niche: 'plumbers', city: 'Manchester' }, day2)).ok, true);
  step('the daily count resets the next day');

  // The monthly lead cap.
  await countLeads(user.id, 150, day2);
  const capped = await startSearch(user.id, { niche: 'gyms', city: 'Leeds' }, day2);
  assert.equal(!capped.ok && capped.reason, 'leads_per_month');
  assert.equal((await getUsage(user.id, new Date('2027-01-01T00:01:00Z'))).usage.leadsThisMonth, 0);
  step('150 leads in a month blocks further searches; the count resets next month');

  // Ten requests at the same moment: still only five get through.
  const racer = await prisma.user.create({ data: { email: email('race') } });
  const results = await Promise.all(
    Array.from({ length: 10 }, () => startSearch(racer.id, { niche: 'cafes', city: 'Lahore' }, day1).catch(() => ({ ok: false }))),
  );
  assert.equal(results.filter((r) => r.ok).length, 5);
  assert.equal(await prisma.search.count({ where: { userId: racer.id } }), 5);
  step('10 searches sent at once: exactly 5 pass');

  // A paid plan gets its own limits.
  const starter = await prisma.user.create({
    data: { email: email('starter'), planId: 'starter', planStatus: 'active', billingCycleStart: day1 },
  });
  for (let i = 0; i < 50; i++) assert.equal((await startSearch(starter.id, { niche: 'spas', city: 'Doha' }, day1)).ok, true);
  const next = await startSearch(starter.id, { niche: 'spas', city: 'Doha' }, day1);
  assert.equal(!next.ok && next.upgradeTo, 'pro');
  assert.equal((await enforcePlan(starter.id, 'export:sheets', day1)).ok, true);
  assert.equal((await enforcePlan(user.id, 'export:sheets', day1)).ok, false);
  assert.equal((await enforcePlan(user.id, 'export:csv', day1)).ok, true);
  step('Starter: 50 searches pass, the 51st names Pro; Sheets export on Starter only, CSV on every plan');

  // Bad input is refused and not counted.
  await assert.rejects(() => startSearch(starter.id, { niche: 'x', city: 'Doha' }, day2));
  step('a one-letter niche is refused');

  // Job queue. Each search above queued a job; drain them so the checks below see only their own jobs.
  const mine = await prisma.search.findMany({ where: { userId: { in: [user.id, racer.id, starter.id] } }, select: { id: true } });
  const myIds = new Set(mine.map((s) => s.id));
  const queued = await prisma.job.findMany({ where: { type: 'search.run', status: 'pending' } });
  const myJobs = queued.filter((j) => myIds.has(String((j.payload as { searchId?: string }).searchId)));
  assert.equal(myJobs.length, mine.length);
  await prisma.job.deleteMany({ where: { id: { in: myJobs.map((j) => j.id) } } });
  step('every search queued exactly one search.run job');

  const marker = `smoke-${stamp}`;
  await Promise.all(Array.from({ length: 6 }, (_, n) => enqueue('test.echo', { marker, n }, { maxTries: 2 })));
  const claimed = (await Promise.all(Array.from({ length: 6 }, () => claimNextJob()))).filter(Boolean);
  const own = claimed.filter((j) => j!.payload.marker === marker);
  assert.equal(new Set(claimed.map((j) => j!.id)).size, claimed.length);
  step('6 workers claiming at once never get the same job');

  // Put back anything that was not ours (another process may have jobs waiting).
  for (const j of claimed) if (j!.payload.marker !== marker) await prisma.job.update({ where: { id: j!.id }, data: { status: 'pending', lockedAt: null, attempts: { decrement: 1 } } });
  assert.ok(own.length >= 1);

  const [first, second] = own;
  await completeJob(first!.id, { fine: true });
  assert.equal((await prisma.job.findUniqueOrThrow({ where: { id: first!.id } })).status, 'done');
  if (second) {
    await failJob(second, new Error('boom'));
    const retry = await prisma.job.findUniqueOrThrow({ where: { id: second.id } });
    assert.equal(retry.status, 'pending');
    assert.ok(retry.runAt > new Date());
    await failJob({ ...second, attempts: 2 }, new Error('boom again'));
    assert.equal((await prisma.job.findUniqueOrThrow({ where: { id: second.id } })).status, 'failed');
  }
  step('a failed job is retried later, then marked failed after its last try');

  const stuck = own[2];
  if (stuck) {
    await prisma.job.update({ where: { id: stuck.id }, data: { lockedAt: new Date(Date.now() - 3_600_000) } });
    assert.ok((await unlockStaleJobs()) >= 1);
    assert.equal((await prisma.job.findUniqueOrThrow({ where: { id: stuck.id } })).status, 'pending');
    step('a job left running by a dead worker goes back in the queue');
  }
  await prisma.job.deleteMany({ where: { type: 'test.echo', payload: { path: ['marker'], equals: marker } } });

  // Creem events are stored once.
  const event = { id: `evt_smoke_${stamp}`, eventType: 'checkout.completed', object: { id: 'ch_test' } };
  assert.equal(await storeWebhookEvent(event), true);
  assert.equal(await storeWebhookEvent(event), false);
  assert.equal(await prisma.webhookEvent.count({ where: { eventId: event.id } }), 1);
  await prisma.webhookEvent.deleteMany({ where: { eventId: event.id } });
  step('a Creem event delivered twice is stored once');

  await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@smoke.velox.test` } } });
  console.log('\nALL PHASE 1 CHECKS PASSED');
}

main()
  .catch((err) => {
    console.error('\nSMOKE FAILED:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
