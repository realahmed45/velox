// End-to-end check of search, website checks, locking, billing events, integrations and referrals against
// the real database in DATABASE_URL, with Google replaced by made-up places and websites served locally.
// Nothing leaves this computer. It removes what it created.
import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();
process.env.PLACES_MOCK = '1';
process.env.ENRICH_ALLOW_LOCAL = '1';
process.env.MAX_DAILY_PLACES_SPEND_USD = '1000';

import assert from 'node:assert/strict';
import http from 'node:http';
import { inviteMember, onUserCreated, workspaceOverview } from '@velox/core/account';
import { applyCreemEvent } from '@velox/core/billing';
import { prisma } from '@velox/core/db';
import { PLANS } from '@velox/core/config';
import { enrichBusiness } from '@velox/core/enrich/business';
import { createApiKey, getIntegration, pushToWebhook, revokeApiKey, saveWebhookUrl, userForApiKey } from '@velox/core/integrations';
import { getLeads, getPublicLeads, toCsv } from '@velox/core/leads';
import { spendToday } from '@velox/core/places';
import { claimNextJob } from '@velox/core/queue';
import { runSearch } from '@velox/core/search';
import { exportRowsLeft, getUsage, planOf, startAnonymousSearch, startSearch } from '@velox/core/usage';
import { startFixtureSites } from './fixture-sites';

const stamp = Date.now();
const email = (name: string) => `${name}-${stamp}@smoke.velox.test`;
const step = (text: string) => console.log(`  ok  ${text}`);
const niche = `smoketest${stamp}`;

/** Runs every queued job of this test (search and website checks), like the worker would. */
async function drain(mine: (payload: Record<string, unknown>) => boolean) {
  const other: string[] = [];
  let ran = 0;
  for (;;) {
    const job = await claimNextJob();
    if (!job) break;
    if (!mine(job.payload)) {
      other.push(job.id);
      continue;
    }
    if (job.type === 'search.run') await runSearch(String(job.payload.searchId));
    if (job.type === 'enrich.business') await enrichBusiness(String(job.payload.businessId), Number(job.payload.level));
    await prisma.job.update({ where: { id: job.id }, data: { status: 'done', doneAt: new Date(), lockedAt: null } });
    ran++;
  }
  // Jobs that belong to something else go back untouched.
  if (other.length) await prisma.job.updateMany({ where: { id: { in: other } }, data: { status: 'pending', lockedAt: null, attempts: { decrement: 1 } } });
  return ran;
}

async function main() {
  const sites = await startFixtureSites();
  process.env.MOCK_SITE_BASE = sites.base;
  process.env.CREEM_PRODUCT_STARTER_MONTHLY = `prod_starter_${stamp}`;
  process.env.CREEM_PRODUCT_PRO_YEARLY = `prod_pro_y_${stamp}`;
  process.env.CREEM_PRODUCT_LTD = `prod_ltd_${stamp}`;
  const myBusinesses = new Set<string>();
  const mySearches = new Set<string>();
  const mine = (p: Record<string, unknown>) => mySearches.has(String(p.searchId)) || myBusinesses.has(String(p.businessId));
  const track = async (searchId: string) => {
    mySearches.add(searchId);
    const ran = await drain(mine);
    for (const r of await prisma.searchResult.findMany({ where: { searchId } })) myBusinesses.add(r.businessId);
    return ran + (await drain(mine));
  };

  // ── Free search: 30 results, contact columns locked ─────────────────────────────────────────────────
  const free = await prisma.user.create({ data: { email: email('free') } });
  const before = await spendToday();
  const s1 = await startSearch(free.id, { niche, city: 'Dubai' });
  assert.ok(s1.ok);
  await track(s1.searchId);
  const search1 = await prisma.search.findUniqueOrThrow({ where: { id: s1.searchId } });
  assert.equal(search1.status, 'done');
  assert.equal(search1.resultCount, 30);
  assert.equal(search1.fromCache, false);
  assert.equal((await spendToday()).requests - before.requests, 2);
  assert.equal((await getUsage(free.id)).usage.leadsThisMonth, 30);
  const freeView = await getLeads(s1.searchId, 'free');
  assert.equal(freeView.rows.length, 30);
  const real = await prisma.business.findFirstOrThrow({ where: { id: freeView.rows[0].id } });
  assert.equal(freeView.rows[0].cells.name, real.name);
  assert.notEqual(freeView.rows[0].cells.phone, real.phone);
  assert.ok(!JSON.stringify(freeView.rows).includes(real.phone!), 'a locked phone number leaked');
  assert.ok(!JSON.stringify(freeView.rows).includes('@sample'), 'a locked email leaked');
  assert.equal(freeView.rows[0].cells.website, real.website);
  assert.equal(freeView.rows[0].cells.runsMetaAds, 'Yes');
  assert.equal(freeView.rows[0].cells.whatsappButton, 'Yes');
  assert.equal(freeView.rows[1].cells.whatsappButton, 'No');
  assert.equal(freeView.columns.find((c) => c.key === 'phone')!.unlockPlan, 'starter');
  assert.equal(await prisma.job.count({ where: { type: 'enrich.business', payload: { path: ['businessId'], equals: real.id } } }), 1);
  const freeCsv = toCsv(freeView.columns, freeView.rows, { source: 'velox.click' });
  assert.ok(!freeCsv.includes(real.phone!) && !freeCsv.includes('@sample') && freeCsv.includes('velox.click'));
  assert.equal(await exportRowsLeft(free.id, PLANS.free), 50);
  await prisma.export.create({ data: { userId: free.id, searchId: s1.searchId, format: 'csv', rowCount: 30 } });
  assert.equal(await exportRowsLeft(free.id, PLANS.free), 20);
  step('Free search: 30 businesses from 2 Google requests, sales flags shown, phone and email locked and never sent, CSV capped at 50 rows a month');

  // ── Starter: same query comes from the cache, sees contact data, websites get checked ───────────────
  const starter = await prisma.user.create({ data: { email: email('starter'), planId: 'starter', planStatus: 'active', billingCycleStart: new Date() } });
  const mid = await spendToday();
  const s2 = await startSearch(starter.id, { niche: `  ${niche.toUpperCase()} `, city: 'dubai' });
  assert.ok(s2.ok);
  const checks = await track(s2.searchId);
  const search2 = await prisma.search.findUniqueOrThrow({ where: { id: s2.searchId } });
  assert.equal(search2.resultCount, 45);
  // The free search stored 40 of Google's 45; the paid one needs 60, so Google is asked again (3 requests).
  assert.equal((await spendToday()).requests - mid.requests, 3);
  const s3 = await startSearch(starter.id, { niche, city: 'Dubai' });
  assert.ok(s3.ok);
  const mid2 = await spendToday();
  await track(s3.searchId);
  assert.equal((await prisma.search.findUniqueOrThrow({ where: { id: s3.searchId } })).fromCache, true);
  assert.equal((await spendToday()).requests, mid2.requests);
  step('Starter: 45 businesses; the same search again costs no Google request (cache)');

  assert.ok(checks > 30, `expected website checks to run, ran ${checks}`);
  const view = await getLeads(s2.searchId, 'starter');
  const at = (n: number) => view.rows[n];
  assert.equal(at(0).cells.phone, '+000 555 1000');
  assert.equal(at(0).cells.email, 'owner0@sample-site.test');
  assert.equal(at(0).cells.whatsapp, '+971500000000');
  assert.equal(at(0).links.whatsapp, 'https://wa.me/971500000000');
  assert.equal(at(0).cells.runsMetaAds, 'Yes');
  assert.ok(at(0).cells.socialLinks.includes('facebook.com/sample0'));
  assert.equal(at(1).cells.email, 'info@sample1.test');
  assert.equal(at(1).cells.whatsapp, 'No');
  assert.equal(at(2).cells.email, 'contact2@sample-site.test');
  assert.equal(at(3).cells.email, '');
  assert.equal(at(7).cells.hasWebsite, 'No');
  assert.equal(at(7).cells.email, '');
  assert.equal(at(0).cells.techStack, 'WordPress, Analytics'); // locked on Starter: placeholder, not the real list
  assert.equal(view.checking, 0);
  const e3 = await prisma.enrichment.findUniqueOrThrow({ where: { businessId: at(3).id } });
  assert.ok(e3.siteError && (e3.siteIssues as string[]).includes('Website did not load'));
  const e1 = await prisma.enrichment.findUniqueOrThrow({ where: { businessId: at(1).id } });
  assert.ok((e1.siteIssues as string[]).includes('Not set up for mobile') && (e1.siteIssues as string[]).includes('No SSL (not https)'));
  step('website checks: email (link, written-out, contact page), WhatsApp, socials, Meta Pixel, broken and non-mobile sites');

  // Filters and sorting.
  assert.ok((await getLeads(s2.searchId, 'starter', { hasWebsite: false })).rows.every((r) => r.cells.hasWebsite === 'No'));
  assert.ok((await getLeads(s2.searchId, 'starter', { hasEmail: true })).rows.every((r) => r.cells.email));
  assert.ok((await getLeads(s2.searchId, 'starter', { hasWhatsapp: true })).rows.length >= 4);
  const byRating = (await getLeads(s2.searchId, 'starter', { sort: 'rating', dir: 'desc' })).rows.map((r) => Number(r.cells.rating) || 0);
  assert.deepEqual(byRating, [...byRating].sort((a, b) => b - a));
  // A Free user cannot use a filter on a locked column to learn who has an email.
  assert.equal((await getLeads(s1.searchId, 'free', { hasEmail: true })).rows.length, 30);
  step('filters (website, email, WhatsApp), sorting, and no filtering on locked columns');

  // Pro: tech stack and email checks unlocked.
  const pro = await prisma.user.create({ data: { email: email('pro'), planId: 'pro', planStatus: 'active', billingCycleStart: new Date() } });
  const s4 = await startSearch(pro.id, { niche, city: 'Dubai' });
  assert.ok(s4.ok);
  await track(s4.searchId);
  const proView = await getLeads(s4.searchId, 'pro');
  assert.ok(proView.rows[0].cells.techStack.includes('WordPress'));
  assert.ok(proView.rows[0].cells.emailVerified.length > 0);
  assert.ok(proView.columns.every((c) => !c.locked));
  step('Pro: tech stack and email check visible, all columns unlocked');

  // CSV.
  const csv = toCsv(view.columns, view.rows, { source: 'velox.click' });
  assert.equal(csv.trim().split('\r\n').length, 46);
  assert.ok(csv.includes('owner0@sample-site.test') && !csv.includes('WordPress'));
  step('CSV export: 45 rows plus header, unlocked columns only');

  // ── Cost guard ──────────────────────────────────────────────────────────────────────────────────────
  process.env.MAX_DAILY_PLACES_SPEND_USD = '0';
  const s5 = await startSearch(pro.id, { niche: `${niche}b`, city: 'Doha' });
  assert.ok(s5.ok);
  mySearches.add(s5.searchId);
  const spendBefore = (await spendToday()).requests;
  await drain(mine);
  const deferred = await prisma.search.findUniqueOrThrow({ where: { id: s5.searchId } });
  assert.equal(deferred.status, 'queued');
  assert.ok(deferred.note?.includes('tomorrow'));
  assert.equal((await spendToday()).requests, spendBefore);
  const later = await prisma.job.findFirstOrThrow({ where: { type: 'search.run', status: 'pending', payload: { path: ['searchId'], equals: s5.searchId } } });
  assert.ok(later.runAt > new Date());
  process.env.MAX_DAILY_PLACES_SPEND_USD = '1000';
  step('cost guard: over the daily budget, a new search waits for tomorrow and no Google request is made');

  // ── Anonymous preview ───────────────────────────────────────────────────────────────────────────────
  const ip = `ip-${stamp}`;
  const a1 = await startAnonymousSearch(ip, { niche, city: 'Dubai' });
  assert.ok(a1.ok);
  await track(a1.searchId);
  const anon = await getLeads(a1.searchId, 'free');
  assert.equal(anon.rows.length, 10);
  assert.equal(anon.columns.find((c) => c.key === 'email')!.locked, true);
  assert.ok((await startAnonymousSearch(ip, { niche, city: 'Dubai' })).ok);
  assert.ok((await startAnonymousSearch(ip, { niche, city: 'Dubai' })).ok);
  assert.equal((await startAnonymousSearch(ip, { niche, city: 'Dubai' })).ok, false);
  for (const s of await prisma.search.findMany({ where: { ipHash: ip } })) mySearches.add(s.id);
  await drain(mine);
  step('preview without login: 10 businesses, contact locked, 3 a day per visitor');

  // ── Public lead page and removal ────────────────────────────────────────────────────────────────────
  const pub = await getPublicLeads(`${niche}-in-dubai`);
  assert.ok(pub && pub.rows.length === 10 && pub.columns.find((c) => c.key === 'phone')!.locked);
  await prisma.business.update({ where: { id: view.rows[0].id }, data: { suppressed: true } });
  assert.ok(!(await getLeads(s2.searchId, 'starter')).rows.some((r) => r.id === view.rows[0].id));
  assert.ok(!(await getPublicLeads(`${niche}-in-dubai`))!.rows.some((r) => r.id === view.rows[0].id));
  step('public lead page shows 10 rows with contact locked; a hidden business disappears everywhere');

  // ── Creem events ────────────────────────────────────────────────────────────────────────────────────
  const buyer = await prisma.user.create({ data: { email: email('buyer') } });
  const referrer = await prisma.user.create({ data: { email: email('referrer') } });
  await onUserCreated(referrer.id);
  await onUserCreated(buyer.id, (await prisma.user.findUniqueOrThrow({ where: { id: referrer.id } })).refCode);
  assert.equal((await prisma.referral.findUniqueOrThrow({ where: { referredUserId: buyer.id } })).status, 'signed_up');
  const sub = {
    id: `sub_${stamp}`,
    object: 'subscription',
    status: 'active',
    product: { id: process.env.CREEM_PRODUCT_STARTER_MONTHLY },
    customer: { id: `cust_${stamp}`, email: buyer.email },
    current_period_start_date: '2026-12-09T10:00:00.000Z',
    current_period_end_date: '2099-01-09T10:00:00.000Z',
    metadata: { userId: buyer.id },
  };
  const user = () => prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
  await applyCreemEvent({ id: 'e1', eventType: 'checkout.completed', object: { id: 'ch_1', object: 'checkout', product: sub.product, customer: sub.customer, subscription: { ...sub, product: sub.product.id, customer: sub.customer.id }, metadata: { userId: buyer.id } } });
  let u = await user();
  assert.deepEqual([u.planId, u.planStatus, u.billingInterval, u.creemSubscriptionId, u.creemCustomerId], ['starter', 'active', 'month', sub.id, sub.customer.id]);
  assert.equal((await planOf(buyer.id)).id, 'starter');
  assert.equal((await prisma.referral.findUniqueOrThrow({ where: { referredUserId: buyer.id } })).status, 'paid');
  step('checkout.completed: the buyer is on Starter and the referral is marked paid');

  await applyCreemEvent({ id: 'e2', eventType: 'subscription.paid', object: { ...sub, product: { id: process.env.CREEM_PRODUCT_PRO_YEARLY } } });
  u = await user();
  assert.deepEqual([u.planId, u.billingInterval], ['pro', 'year']);
  await applyCreemEvent({ id: 'e3', eventType: 'subscription.past_due', object: sub });
  assert.equal((await user()).planStatus, 'past_due');
  assert.equal((await planOf(buyer.id)).id, 'pro');
  await applyCreemEvent({ id: 'e4', eventType: 'subscription.paid', object: { ...sub, product: { id: process.env.CREEM_PRODUCT_PRO_YEARLY } } });
  await applyCreemEvent({ id: 'e5', eventType: 'subscription.scheduled_cancel', object: { ...sub, status: 'scheduled_cancel' } });
  u = await user();
  assert.equal(u.planStatus, 'cancelled');
  assert.equal((await planOf(buyer.id)).id, 'pro');
  assert.equal((await planOf(buyer.id, new Date('2099-02-01T00:00:00Z'))).id, 'free');
  await applyCreemEvent({ id: 'e6', eventType: 'subscription.canceled', object: { ...sub, status: 'canceled', current_period_end_date: '2026-01-01T00:00:00.000Z' } });
  u = await user();
  assert.deepEqual([u.planId, u.planStatus, u.creemSubscriptionId], ['free', 'free', null]);
  step('plan change, failed payment, scheduled cancel (keeps the plan until the period ends) and final cancel');

  await applyCreemEvent({ id: 'e7', eventType: 'checkout.completed', object: { id: 'ch_2', product: { id: process.env.CREEM_PRODUCT_LTD }, customer: sub.customer, metadata: { userId: buyer.id } } });
  assert.deepEqual([(await user()).planId, (await user()).planStatus], ['ltd', 'lifetime']);
  await applyCreemEvent({ id: 'e8', eventType: 'subscription.canceled', object: { ...sub, status: 'canceled' } });
  assert.equal((await user()).planStatus, 'lifetime');
  await applyCreemEvent({ id: 'e9', eventType: 'refund.created', object: { id: 'ref_1', object: 'refund', customer: sub.customer } });
  assert.equal((await user()).planId, 'free');
  assert.equal(await applyCreemEvent({ id: 'e10', eventType: 'checkout.completed', object: { product: { id: 'prod_unknown' }, customer: { id: 'x', email: 'nobody@nowhere.test' } } }), 'no matching user');
  step('lifetime deal is not undone by an old subscription ending; a refund returns the account to Free');

  // ── Integrations ────────────────────────────────────────────────────────────────────────────────────
  await assert.rejects(() => saveWebhookUrl(pro.id, 'webhook', 'http://insecure.example.com/hook'));
  await assert.rejects(() => saveWebhookUrl(pro.id, 'webhook', 'not a url'));
  let received: any = null;
  const hook = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received = JSON.parse(body);
      res.end('ok');
    });
  });
  await new Promise<void>((r) => hook.listen(0, '127.0.0.1', r));
  const hookUrl = `http://127.0.0.1:${(hook.address() as { port: number }).port}/hook`;
  // Saved directly here because the saving function (rightly) only accepts https addresses.
  const { encryptSecret } = await import('@velox/core/crypto');
  await prisma.integration.upsert({ where: { userId: pro.id }, create: { userId: pro.id, webhookUrl: encryptSecret(hookUrl) }, update: { webhookUrl: encryptSecret(hookUrl) } });
  const stored = await prisma.integration.findUniqueOrThrow({ where: { userId: pro.id } });
  assert.ok(!stored.webhookUrl!.includes('127.0.0.1'), 'webhook address is stored unencrypted');
  assert.equal((await getIntegration(pro.id)).webhookUrl, hookUrl);
  await pushToWebhook(pro.id, 'webhook', { id: s4.searchId, niche, city: 'Dubai' }, proView.columns, proView.rows);
  await new Promise<void>((r) => hook.close(() => r()));
  assert.equal(received.count, proView.rows.length);
  assert.equal(received.leads[1].email, 'info@sample1.test');
  step('webhook push delivers all leads as JSON; the address is stored encrypted; http addresses are refused');

  const key = await createApiKey(pro.id);
  assert.equal((await userForApiKey(key))?.id, pro.id);
  assert.equal(await userForApiKey('vx_wrong'), null);
  assert.ok(!(await prisma.integration.findUniqueOrThrow({ where: { userId: pro.id } })).apiKeyHash!.includes(key.slice(3)));
  await revokeApiKey(pro.id);
  assert.equal(await userForApiKey(key), null);
  step('API key: works, is stored only as a hash, stops working when deleted');

  // ── Workspace ───────────────────────────────────────────────────────────────────────────────────────
  const mate = await prisma.user.create({ data: { email: email('mate') } });
  await inviteMember(pro.id, mate.email);
  assert.equal((await planOf(mate.id)).id, 'pro');
  await assert.rejects(() => inviteMember(pro.id, email('third')), /seat/);
  const later2 = email('later');
  await prisma.user.update({ where: { id: mate.id }, data: { workspaceId: null, role: 'owner' } });
  await inviteMember(pro.id, later2);
  const joined = await prisma.user.create({ data: { email: later2 } });
  await onUserCreated(joined.id);
  assert.equal((await planOf(joined.id)).id, 'pro');
  assert.equal((await workspaceOverview(pro.id)).seatsUsed, 2);
  await assert.rejects(() => inviteMember(starter.id, email('x')), /seat/);
  step('workspace: a member uses the owner\'s plan, seats are limited by the plan, invites join on sign-up');

  // ── Clean up ────────────────────────────────────────────────────────────────────────────────────────
  await prisma.job.deleteMany({ where: { OR: [...mySearches].map((id) => ({ payload: { path: ['searchId'], equals: id } })) } });
  await prisma.workspace.deleteMany({ where: { ownerId: pro.id } }).catch(() => {});
  await prisma.user.updateMany({ where: { email: { endsWith: `-${stamp}@smoke.velox.test` } }, data: { workspaceId: null } });
  await prisma.workspace.deleteMany({ where: { owner: { email: { endsWith: `-${stamp}@smoke.velox.test` } } } });
  await prisma.referral.deleteMany({ where: { referrerId: referrer.id } });
  await prisma.search.deleteMany({ where: { ipHash: ip } });
  await prisma.user.deleteMany({ where: { email: { endsWith: `-${stamp}@smoke.velox.test` } } });
  await prisma.business.deleteMany({ where: { id: { in: [...myBusinesses] } } });
  await prisma.placeQuery.deleteMany({ where: { cacheKey: { startsWith: niche } } });
  await sites.close();
  console.log('\nALL PRODUCT CHECKS PASSED');
}

main()
  .catch((err) => {
    console.error('\nSMOKE FAILED:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
