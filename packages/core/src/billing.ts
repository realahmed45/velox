// Creem.io billing (CLAUDE.md section 7). Endpoints and payload shapes were read from docs.creem.io on
// 2026-12-09: POST /v1/checkouts, POST /v1/customers/billing, POST /v1/subscriptions/{id}/cancel,
// header x-api-key, test server https://test-api.creem.io.
// In webhooks, "object" is a checkout (checkout.completed), a subscription (subscription.*) or a refund.
import type { User } from '@prisma/client';
import { getPlan, type PlanId } from './config/plans';
import type { CreemEvent } from './creem';
import { prisma } from './db';
import { requireEnv } from './env';

export type Interval = 'month' | 'year';

/** Env variable that holds the Creem product id for each thing we sell. */
const PRODUCT_ENV: Array<{ env: string; planId: PlanId; interval: Interval | null }> = [
  { env: 'CREEM_PRODUCT_STARTER_MONTHLY', planId: 'starter', interval: 'month' },
  { env: 'CREEM_PRODUCT_STARTER_YEARLY', planId: 'starter', interval: 'year' },
  { env: 'CREEM_PRODUCT_PRO_MONTHLY', planId: 'pro', interval: 'month' },
  { env: 'CREEM_PRODUCT_PRO_YEARLY', planId: 'pro', interval: 'year' },
  { env: 'CREEM_PRODUCT_AGENCY_MONTHLY', planId: 'agency', interval: 'month' },
  { env: 'CREEM_PRODUCT_AGENCY_YEARLY', planId: 'agency', interval: 'year' },
  { env: 'CREEM_PRODUCT_LTD', planId: 'ltd', interval: null },
];

export function productIdFor(planId: PlanId, interval: Interval | null): string | null {
  const entry = PRODUCT_ENV.find((p) => p.planId === planId && p.interval === (planId === 'ltd' ? null : interval));
  return (entry && process.env[entry.env]) || null;
}

export function planForProduct(productId: string | null | undefined) {
  if (!productId) return null;
  return PRODUCT_ENV.find((p) => process.env[p.env] === productId) ?? null;
}

export const billingConfigured = () => Boolean(process.env.CREEM_API_KEY);

function apiBase(): string {
  if (process.env.CREEM_API_BASE) return process.env.CREEM_API_BASE.replace(/\/$/, '');
  const test = process.env.CREEM_TEST_MODE === '1' || (process.env.CREEM_API_KEY ?? '').startsWith('creem_test_');
  return test ? 'https://test-api.creem.io' : 'https://api.creem.io';
}

async function creem<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'POST',
    headers: { 'x-api-key': requireEnv('CREEM_API_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Creem ${path} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

/** Creates a Creem checkout and returns the URL to send the user to. */
export async function createCheckout(user: Pick<User, 'id' | 'email'>, planId: PlanId, interval: Interval): Promise<string> {
  const productId = productIdFor(planId, interval);
  if (!productId) throw new Error(`No Creem product is configured for ${planId} (${interval}).`);
  const appUrl = requireEnv('APP_URL').replace(/\/$/, '');
  const checkout = await creem<{ checkout_url: string }>('/v1/checkouts', {
    product_id: productId,
    request_id: `${user.id}:${Date.now()}`,
    customer: { email: user.email },
    success_url: `${appUrl}/billing?status=success`,
    metadata: { userId: user.id, planId },
  });
  return checkout.checkout_url;
}

/** Link to Creem's own page where the customer updates the card, sees invoices or cancels. */
export async function customerPortalUrl(creemCustomerId: string): Promise<string> {
  const data = await creem<{ customer_portal_link: string }>('/v1/customers/billing', { customer_id: creemCustomerId });
  return data.customer_portal_link;
}

/** One-click cancel: the plan stays until the end of the paid period, then the account goes back to Free. */
export async function cancelSubscription(user: Pick<User, 'id' | 'creemSubscriptionId'>): Promise<void> {
  if (!user.creemSubscriptionId) throw new Error('There is no subscription to cancel.');
  const sub = await creem<Sub>(`/v1/subscriptions/${user.creemSubscriptionId}/cancel`, { mode: 'scheduled', onExecute: 'cancel' });
  // The webhook will confirm this; setting it now makes the page correct straight away.
  await prisma.user.update({
    where: { id: user.id },
    data: { planStatus: 'cancelled', planEndsAt: date(sub.current_period_end_date) ?? new Date() },
  });
}

// ── Webhook events → plan changes ───────────────────────────────────────────────────────────────────────
type Ref = string | { id?: string; email?: string } | null | undefined;
interface Sub {
  id?: string;
  status?: string;
  product?: Ref;
  customer?: Ref;
  metadata?: Record<string, unknown> | null;
  current_period_start_date?: string;
  current_period_end_date?: string;
}

const idOf = (ref: Ref) => (typeof ref === 'string' ? ref : (ref?.id ?? null));
const emailOf = (ref: Ref) => (typeof ref === 'object' && ref ? (ref.email ?? null) : null);
const date = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? new Date(v) : null);

async function findUser(opts: { userId?: unknown; subscriptionId?: string | null; customerId?: string | null; email?: string | null }) {
  if (typeof opts.userId === 'string') {
    const u = await prisma.user.findUnique({ where: { id: opts.userId } });
    if (u) return u;
  }
  if (opts.subscriptionId) {
    const u = await prisma.user.findUnique({ where: { creemSubscriptionId: opts.subscriptionId } });
    if (u) return u;
  }
  if (opts.customerId) {
    const u = await prisma.user.findUnique({ where: { creemCustomerId: opts.customerId } });
    if (u) return u;
  }
  if (opts.email) return prisma.user.findUnique({ where: { email: opts.email.toLowerCase() } });
  return null;
}

/** The first payment by someone who was invited: the inviter is owed one free month. */
async function markReferralPaid(userId: string) {
  await prisma.referral.updateMany({ where: { referredUserId: userId, status: 'signed_up' }, data: { status: 'paid', paidAt: new Date() } });
}

/**
 * Applies one Creem event to the user's plan. Safe to run twice for the same event.
 * Returns a short description of what it did, stored with the event for the admin page.
 */
export async function applyCreemEvent(event: CreemEvent): Promise<string> {
  const obj = (event.object ?? {}) as Record<string, any>;

  if (event.eventType === 'checkout.completed') {
    const sub = (obj.subscription ?? null) as Sub | null;
    const user = await findUser({ userId: obj.metadata?.userId, customerId: idOf(obj.customer), email: emailOf(obj.customer) });
    if (!user) return 'no matching user';
    const product = planForProduct(idOf(obj.product));
    if (!product) return `unknown product ${idOf(obj.product)}`;
    if (product.planId === 'ltd') {
      await prisma.user.update({
        where: { id: user.id },
        data: { planId: 'ltd', planStatus: 'lifetime', billingInterval: null, planEndsAt: null, creemCustomerId: idOf(obj.customer), billingCycleStart: new Date() },
      });
    } else {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          planId: product.planId,
          planStatus: 'active',
          billingInterval: product.interval,
          planEndsAt: null,
          creemCustomerId: idOf(obj.customer),
          creemSubscriptionId: sub?.id ?? user.creemSubscriptionId,
          billingCycleStart: date(sub?.current_period_start_date) ?? new Date(),
        },
      });
    }
    await markReferralPaid(user.id);
    return `${user.email} now on ${getPlan(product.planId).name}`;
  }

  if (event.eventType.startsWith('subscription.')) {
    const sub = obj as Sub;
    const user = await findUser({ userId: sub.metadata?.userId, subscriptionId: sub.id, customerId: idOf(sub.customer), email: emailOf(sub.customer) });
    if (!user) return 'no matching user';
    // A lifetime deal is never changed by subscription events (for example an old subscription ending).
    if (user.planStatus === 'lifetime') return 'lifetime user, ignored';
    // Events about an older subscription must not touch the current one.
    if (user.creemSubscriptionId && sub.id && user.creemSubscriptionId !== sub.id && event.eventType !== 'subscription.active' && event.eventType !== 'subscription.paid') {
      return 'event is for an older subscription, ignored';
    }
    const product = planForProduct(idOf(sub.product));
    const periodEnd = date(sub.current_period_end_date);

    switch (event.eventType) {
      case 'subscription.active':
      case 'subscription.paid':
      case 'subscription.update': {
        if (!product || product.planId === 'ltd') return `unknown product ${idOf(sub.product)}`;
        if (event.eventType === 'subscription.update' && sub.status !== 'active') return 'update without active status, ignored';
        await prisma.user.update({
          where: { id: user.id },
          data: {
            planId: product.planId,
            planStatus: 'active',
            billingInterval: product.interval,
            planEndsAt: null,
            creemSubscriptionId: sub.id,
            creemCustomerId: idOf(sub.customer) ?? user.creemCustomerId,
            billingCycleStart: date(sub.current_period_start_date) ?? user.billingCycleStart ?? new Date(),
          },
        });
        await markReferralPaid(user.id);
        return `${user.email} active on ${getPlan(product.planId).name}`;
      }
      case 'subscription.past_due':
      case 'subscription.unpaid':
        await prisma.user.update({ where: { id: user.id }, data: { planStatus: 'past_due' } });
        return `${user.email} past due`;
      case 'subscription.scheduled_cancel':
        await prisma.user.update({ where: { id: user.id }, data: { planStatus: 'cancelled', planEndsAt: periodEnd ?? new Date() } });
        return `${user.email} cancels at period end`;
      case 'subscription.canceled': {
        // Paid time that is left is kept; after it the account is Free (data stays, columns lock again).
        const stillPaid = periodEnd && periodEnd > new Date();
        await prisma.user.update({
          where: { id: user.id },
          data: stillPaid
            ? { planStatus: 'cancelled', planEndsAt: periodEnd }
            : { planStatus: 'free', planId: 'free', planEndsAt: null, billingInterval: null, creemSubscriptionId: null, billingCycleStart: null },
        });
        return `${user.email} cancelled${stillPaid ? ' (keeps the plan until the period ends)' : ', now Free'}`;
      }
      default:
        return 'stored, no plan change';
    }
  }

  if (event.eventType === 'refund.created') {
    const user = await findUser({ subscriptionId: idOf(obj.subscription), customerId: idOf(obj.customer), email: emailOf(obj.customer) });
    if (!user) return 'no matching user';
    // A refunded purchase loses the plan straight away.
    await prisma.user.update({
      where: { id: user.id },
      data: { planStatus: 'free', planId: 'free', planEndsAt: null, billingInterval: null, billingCycleStart: null },
    });
    return `${user.email} refunded, now Free`;
  }

  return 'stored, no plan change';
}

/** Runs applyCreemEvent for a stored event and records the outcome. */
export async function processWebhookEvent(event: CreemEvent): Promise<void> {
  try {
    const outcome = await applyCreemEvent(event);
    await prisma.webhookEvent.update({ where: { eventId: event.id }, data: { processedAt: new Date(), error: null, payload: { ...(event as object), _outcome: outcome } } });
  } catch (err) {
    await prisma.webhookEvent.update({ where: { eventId: event.id }, data: { error: (err instanceof Error ? err.message : String(err)).slice(0, 500) } });
    throw err;
  }
}
