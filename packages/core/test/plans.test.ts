import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { annualUsd, PLAN_LADDER, PLANS } from '../src/config/plans';
import { verifyCreemSignature } from '../src/creem';
import { cacheKeyFor, decide, effectivePlan, leadPeriod } from '../src/usage';

const none = { searchesToday: 0, leadsThisMonth: 0 };

test('plan numbers match the briefing', () => {
  assert.deepEqual(
    PLAN_LADDER.map((id) => [PLANS[id].monthlyUsd, PLANS[id].searchesPerDay, PLANS[id].leadsPerMonth, PLANS[id].seats]),
    [
      [0, 5, 150, 1],
      [8, 50, 3000, 1],
      [20, 200, 15000, 2],
      [40, 1000, 60000, 5],
    ],
  );
  assert.equal(PLANS.free.leadsPerSearch, 30);
  assert.equal(PLANS.free.exportRowsPerMonth, 50);
  for (const c of ['phone', 'email', 'whatsapp', 'socialLinks'] as const) {
    assert.ok(!PLANS.free.columns.includes(c) && PLANS.starter.columns.includes(c));
  }
  assert.equal(PLANS.ltd.leadsPerMonth, PLANS.starter.leadsPerMonth);
  assert.equal(PLANS.ltd.oneTimeUsd, 59);
  assert.deepEqual(PLANS.ltd.columns, PLANS.starter.columns);
  assert.equal(annualUsd(PLANS.starter), 80);
});

test('every plan on the ladder has at least what the plan below has', () => {
  for (let i = 1; i < PLAN_LADDER.length; i++) {
    const low = PLANS[PLAN_LADDER[i - 1]];
    const high = PLANS[PLAN_LADDER[i]];
    assert.ok(high.searchesPerDay > low.searchesPerDay && high.leadsPerMonth > low.leadsPerMonth);
    for (const c of low.columns) assert.ok(high.columns.includes(c), `${high.id} lost column ${c}`);
    for (const e of low.exports) assert.ok(high.exports.includes(e), `${high.id} lost export ${e}`);
  }
});

test('Free: five searches a day, the sixth is blocked and points to Starter', () => {
  assert.deepEqual(decide(PLANS.free, { ...none, searchesToday: 4 }, 'search'), { ok: true });
  const fourth = decide(PLANS.free, { ...none, searchesToday: 5 }, 'search');
  assert.equal(fourth.ok, false);
  assert.equal(!fourth.ok && fourth.reason, 'searches_per_day');
  assert.equal(!fourth.ok && fourth.upgradeTo, 'starter');
});

test('the monthly lead cap blocks searches and names the next plan', () => {
  const d = decide(PLANS.starter, { searchesToday: 0, leadsThisMonth: 3000 }, 'search');
  assert.equal(!d.ok && d.reason, 'leads_per_month');
  assert.equal(!d.ok && d.upgradeTo, 'pro');
  const top = decide(PLANS.agency, { searchesToday: 1000, leadsThisMonth: 0 }, 'search');
  assert.equal(!top.ok && top.upgradeTo, null);
});

test('features outside the plan are blocked with the cheapest plan that has them', () => {
  assert.equal(decide(PLANS.free, none, 'export:csv').ok, true);
  const sheets = decide(PLANS.free, none, 'export:sheets');
  assert.equal(!sheets.ok && sheets.upgradeTo, 'starter');
  const ghl = decide(PLANS.ltd, none, 'export:ghl');
  assert.equal(!ghl.ok && ghl.upgradeTo, 'pro');
  const api = decide(PLANS.pro, none, 'export:api');
  assert.equal(!api.ok && api.upgradeTo, 'agency');
  assert.equal(decide(PLANS.free, none, 'column:phone').ok, false);
  assert.equal(decide(PLANS.starter, none, 'column:phone').ok, true);
  assert.equal(decide(PLANS.starter, none, 'column:techStack').ok, false);
  assert.equal(decide(PLANS.starter, none, 'enrich:ads').ok, true);
  assert.equal(decide(PLANS.starter, none, 'enrich:verify').ok, true);
  assert.equal(decide(PLANS.free, none, 'enrich:verify').ok, false);
});

test('a cancelled plan keeps working until the paid period ends, then becomes Free', () => {
  const now = new Date('2026-12-09T10:00:00Z');
  const base = { planId: 'pro', billingCycleStart: new Date('2026-11-20T08:00:00Z') };
  assert.equal(effectivePlan({ ...base, planStatus: 'active', planEndsAt: null }, now).id, 'pro');
  assert.equal(effectivePlan({ ...base, planStatus: 'past_due', planEndsAt: null }, now).id, 'pro');
  assert.equal(effectivePlan({ ...base, planStatus: 'cancelled', planEndsAt: new Date('2026-12-20T08:00:00Z') }, now).id, 'pro');
  assert.equal(effectivePlan({ ...base, planStatus: 'cancelled', planEndsAt: new Date('2026-12-01T08:00:00Z') }, now).id, 'free');
  assert.equal(effectivePlan({ ...base, planStatus: 'free', planEndsAt: null }, now).id, 'free');
  assert.equal(effectivePlan({ planId: 'ltd', planStatus: 'lifetime', planEndsAt: null, billingCycleStart: null }, now).id, 'ltd');
});

test('lead month: calendar month on Free, billing date on paid plans', () => {
  const now = new Date('2026-12-09T10:00:00Z');
  const free = leadPeriod({ planId: 'free', planStatus: 'free', planEndsAt: null, billingCycleStart: null }, now);
  assert.equal(free.start.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(free.end.toISOString(), '2027-01-01T00:00:00.000Z');

  const paid = { planId: 'starter', planStatus: 'active' as const, planEndsAt: null };
  const p = leadPeriod({ ...paid, billingCycleStart: new Date('2026-10-20T08:30:00Z') }, now);
  assert.equal(p.start.toISOString(), '2026-11-20T08:30:00.000Z');
  assert.equal(p.end.toISOString(), '2026-12-20T08:30:00.000Z');

  // Billed on the 31st: short months use their last day.
  const feb = leadPeriod({ ...paid, billingCycleStart: new Date('2026-01-31T00:00:00Z') }, new Date('2027-03-01T00:00:00Z'));
  assert.equal(feb.start.toISOString(), '2027-02-28T00:00:00.000Z');
  assert.equal(feb.end.toISOString(), '2027-03-31T00:00:00.000Z');
});

test('the same search typed differently shares one cache key', () => {
  assert.equal(cacheKeyFor('  Dentists ', 'DUBAI'), cacheKeyFor('dentists', 'dubai'));
  assert.notEqual(cacheKeyFor('dentists', 'dubai'), cacheKeyFor('dentists', 'doha'));
});

test('Creem signature: only the right HMAC of the exact body passes', () => {
  const secret = 'whsec_test';
  const body = '{"id":"evt_1","eventType":"checkout.completed"}';
  const good = crypto.createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(verifyCreemSignature(body, good, secret), true);
  assert.equal(verifyCreemSignature(body + ' ', good, secret), false);
  assert.equal(verifyCreemSignature(body, good, 'other'), false);
  assert.equal(verifyCreemSignature(body, null, secret), false);
  assert.equal(verifyCreemSignature(body, 'abc', secret), false);
  assert.equal(verifyCreemSignature(body, good, ''), false);
});
