// Plan limits, enforced on the server in one place (CLAUDE.md section 3).
// `decide` is the pure rule. `enforcePlan` loads the user and asks it. `startSearch` checks and counts in one
// database transaction, so two requests at the same moment cannot both take the last search.
import type { Prisma, User, UsageCounter } from '@prisma/client';
import {
  cheapestPlanWhere,
  getPlan,
  type Column,
  type EnrichKind,
  type ExportKind,
  type Plan,
  type PlanId,
} from './config/plans';
import { prisma } from './db';
import { enqueue } from './queue';

export type Action = 'search' | `export:${ExportKind}` | `enrich:${EnrichKind}` | `column:${Column}`;

export interface Usage {
  searchesToday: number;
  leadsThisMonth: number;
  /** When the monthly lead count resets. */
  periodEnd: Date;
}

export type BlockReason = 'searches_per_day' | 'leads_per_month' | 'not_in_plan';

export interface Block {
  ok: false;
  reason: BlockReason;
  message: string;
  /** The cheapest plan that lifts this limit. Null only on the top plan. */
  upgradeTo: PlanId | null;
}
export type Decision = { ok: true } | Block;

type PlanUser = Pick<User, 'planId' | 'planStatus' | 'planEndsAt' | 'billingCycleStart'>;

/** The plan a user really has right now. A cancelled plan keeps working until the paid period ends. */
export function effectivePlan(user: PlanUser, now = new Date()): Plan {
  if (user.planStatus === 'free') return getPlan('free');
  if (user.planStatus === 'cancelled' && (!user.planEndsAt || user.planEndsAt <= now)) return getPlan('free');
  return getPlan(user.planId);
}

const DAY_MS = 86_400_000;
export const dayKey = (now: Date) => now.toISOString().slice(0, 10);

function atDayOfMonth(year: number, month: number, anchor: Date): Date {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(anchor.getUTCDate(), lastDay),
      anchor.getUTCHours(),
      anchor.getUTCMinutes(),
      anchor.getUTCSeconds(),
    ),
  );
}

/**
 * Start and end of the month the lead cap counts in. Paid plans count from the billing date;
 * everyone else counts by calendar month (UTC).
 */
export function leadPeriod(user: PlanUser, now = new Date()): { start: Date; end: Date } {
  const paid = effectivePlan(user, now).id !== 'free' && user.billingCycleStart;
  const anchor = paid ? user.billingCycleStart! : new Date(Date.UTC(2000, 0, 1));
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  let start = atDayOfMonth(y, m, anchor);
  if (start > now) start = atDayOfMonth(y, m - 1, anchor);
  const end = atDayOfMonth(start.getUTCFullYear(), start.getUTCMonth() + 1, anchor);
  return { start, end };
}

/** The pure rule: may a user on `plan` with this `usage` do `action`? */
export function decide(plan: Plan, usage: Pick<Usage, 'searchesToday' | 'leadsThisMonth'>, action: Action): Decision {
  const block = (reason: BlockReason, message: string, better: (p: Plan) => boolean): Block => {
    const upgrade = cheapestPlanWhere(plan, better);
    return { ok: false, reason, message, upgradeTo: upgrade?.id ?? null };
  };

  if (action === 'search') {
    if (usage.searchesToday >= plan.searchesPerDay) {
      return block(
        'searches_per_day',
        `You have used all ${plan.searchesPerDay} searches for today on the ${plan.name} plan.`,
        (p) => p.searchesPerDay > plan.searchesPerDay,
      );
    }
    if (usage.leadsThisMonth >= plan.leadsPerMonth) {
      return block(
        'leads_per_month',
        `You have reached ${plan.leadsPerMonth.toLocaleString('en-US')} leads this month on the ${plan.name} plan.`,
        (p) => p.leadsPerMonth > plan.leadsPerMonth,
      );
    }
    return { ok: true };
  }

  const [kind, name] = action.split(':') as ['export' | 'enrich' | 'column', string];
  const has = (p: Plan) =>
    kind === 'export'
      ? p.exports.includes(name as ExportKind)
      : kind === 'enrich'
        ? p.enrichment.includes(name as EnrichKind)
        : p.columns.includes(name as Column);
  if (has(plan)) return { ok: true };
  return block('not_in_plan', `This is not included in the ${plan.name} plan.`, has);
}

/** The counter as it should read right now: a new day or a new month starts from zero. */
function rolled(counter: UsageCounter | null, user: PlanUser, now: Date) {
  const period = leadPeriod(user, now);
  const sameDay = counter?.day === dayKey(now);
  const samePeriod = counter ? counter.periodStart.getTime() === period.start.getTime() : false;
  return {
    day: dayKey(now),
    searchesToday: sameDay ? counter!.searchesToday : 0,
    periodStart: period.start,
    leadsThisMonth: samePeriod ? counter!.leadsThisMonth : 0,
    periodEnd: period.end,
  };
}

/** Rows this user may still export this calendar month. null means the plan has no cap. */
export async function exportRowsLeft(userId: string, plan: Plan, now = new Date()): Promise<number | null> {
  if (plan.exportRowsPerMonth === null) return null;
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const used = await prisma.export.aggregate({ where: { userId, createdAt: { gte: monthStart } }, _sum: { rowCount: true } });
  return Math.max(0, plan.exportRowsPerMonth - (used._sum.rowCount ?? 0));
}

/** How deep website checks go on a plan: 0 listing only, 1 website and ads, 2 also email checks. */
export const enrichLevelOf = (plan: Plan) => (plan.enrichment.includes('verify') ? 2 : plan.enrichment.includes('site') ? 1 : 0);

/**
 * Whose plan applies to this user. A member of a workspace uses the plan of the workspace owner;
 * everyone else uses their own.
 */
async function planOwner<T extends PlanUser & { id: string; workspaceId: string | null; role: string }>(
  db: Prisma.TransactionClient | typeof prisma,
  user: T,
): Promise<PlanUser> {
  if (!user.workspaceId || user.role === 'owner') return user;
  const workspace = await db.workspace.findUnique({ where: { id: user.workspaceId }, include: { owner: true } });
  return workspace?.owner ?? user;
}

export async function planOf(userId: string, now = new Date()): Promise<Plan> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return effectivePlan(await planOwner(prisma, user), now);
}

export async function getUsage(userId: string, now = new Date()): Promise<{ plan: Plan; usage: Usage }> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { usage: true } });
  const r = rolled(user.usage, user, now);
  return {
    plan: effectivePlan(await planOwner(prisma, user), now),
    usage: { searchesToday: r.searchesToday, leadsThisMonth: r.leadsThisMonth, periodEnd: r.periodEnd },
  };
}

/** The one gate for every plan-limited action. Checks only; it does not count anything. */
export async function enforcePlan(userId: string, action: Action, now = new Date()): Promise<Decision> {
  const { plan, usage } = await getUsage(userId, now);
  return decide(plan, usage, action);
}

/** Locks the user's counter row for the rest of the transaction and returns it rolled to today. */
async function lockCounter(tx: Prisma.TransactionClient, userId: string, now: Date) {
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  const fresh = rolled(null, user, now);
  await tx.usageCounter.upsert({
    where: { userId },
    create: { userId, day: fresh.day, periodStart: fresh.periodStart },
    update: {},
  });
  await tx.$queryRaw`SELECT "userId" FROM "UsageCounter" WHERE "userId" = ${userId} FOR UPDATE`;
  const counter = await tx.usageCounter.findUniqueOrThrow({ where: { userId } });
  return { user, now: rolled(counter, user, now) };
}

export const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export const cacheKeyFor = (niche: string, city: string, country?: string | null) =>
  [niche, city, country ?? ''].map(normalise).join('|');

export interface SearchInput {
  niche: string;
  city: string;
  country?: string | null;
}

/**
 * Checks the plan, counts the search and queues it, all or nothing.
 * Returns the block (with the plan that lifts it) when the user is at a limit.
 */
export async function startSearch(
  userId: string,
  input: SearchInput,
  now = new Date(),
): Promise<{ ok: true; searchId: string } | Block> {
  const niche = input.niche.trim().replace(/\s+/g, ' ');
  const city = input.city.trim().replace(/\s+/g, ' ');
  const country = input.country?.trim() || null;
  if (niche.length < 2 || niche.length > 80 || city.length < 2 || city.length > 80) {
    throw new Error('Enter a niche and a city (2 to 80 characters each).');
  }

  return prisma.$transaction(async (tx) => {
    const { user, now: usage } = await lockCounter(tx, userId, now);
    const plan = effectivePlan(await planOwner(tx, user), now);
    const decision = decide(plan, usage, 'search');
    if (!decision.ok) return decision;

    await tx.usageCounter.update({
      where: { userId },
      data: {
        day: usage.day,
        searchesToday: usage.searchesToday + 1,
        periodStart: usage.periodStart,
        leadsThisMonth: usage.leadsThisMonth,
      },
    });
    const leadsLeft = plan.leadsPerMonth - usage.leadsThisMonth;
    const search = await tx.search.create({
      data: {
        userId,
        workspaceId: user.workspaceId,
        niche,
        city,
        country,
        cacheKey: cacheKeyFor(niche, city, country),
        // Never deliver more than the plan's per-search size or what is left of the month.
        maxResults: Math.max(1, Math.min(plan.leadsPerSearch, leadsLeft)),
        enrichLevel: enrichLevelOf(plan),
      },
    });
    await enqueue('search.run', { searchId: search.id }, {}, tx);
    return { ok: true as const, searchId: search.id };
  });
}

/** Adds delivered leads to the month's count (called by the search job). */
export async function countLeads(userId: string, leads: number, now = new Date()): Promise<void> {
  if (leads <= 0) return;
  await prisma.$transaction(async (tx) => {
    const { now: usage } = await lockCounter(tx, userId, now);
    await tx.usageCounter.update({
      where: { userId },
      data: {
        day: usage.day,
        searchesToday: usage.searchesToday,
        periodStart: usage.periodStart,
        leadsThisMonth: usage.leadsThisMonth + leads,
      },
    });
  });
}

/** The try-it search on the public page: no login, 10 results, listing data only, 3 a day per visitor. */
export const ANON_SEARCHES_PER_DAY = 3;
export const ANON_RESULTS = 10;

export async function startAnonymousSearch(
  ipHash: string,
  input: SearchInput,
  now = new Date(),
): Promise<{ ok: true; searchId: string } | { ok: false; message: string }> {
  const niche = input.niche.trim().replace(/\s+/g, ' ');
  const city = input.city.trim().replace(/\s+/g, ' ');
  if (niche.length < 2 || niche.length > 80 || city.length < 2 || city.length > 80) {
    return { ok: false, message: 'Enter a niche and a city.' };
  }
  const since = new Date(`${dayKey(now)}T00:00:00Z`);
  const used = await prisma.search.count({ where: { userId: null, ipHash, createdAt: { gte: since } } });
  if (used >= ANON_SEARCHES_PER_DAY) {
    return { ok: false, message: 'You have used the free previews for today. Create a free account to keep searching.' };
  }
  const search = await prisma.search.create({
    data: { ipHash, niche, city, cacheKey: cacheKeyFor(niche, city, null), maxResults: ANON_RESULTS, enrichLevel: 0 },
  });
  await enqueue('search.run', { searchId: search.id });
  return { ok: true, searchId: search.id };
}

export const msUntilTomorrow = (now = new Date()) => DAY_MS - (now.getTime() % DAY_MS);
