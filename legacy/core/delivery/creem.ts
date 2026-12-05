import crypto from 'node:crypto';
import { CREEM_PRODUCT_ENV, FOUNDING_OFFER, PAID_PLANS, type PaidPlanId } from '../config/pricing';
import { appUrl, env, requireEnv } from '../env';
import { fetchJson } from '../scanner/http';

const baseUrl = () => (requireEnv('CREEM_API_KEY').startsWith('creem_test_') ? 'https://test-api.creem.io' : 'https://api.creem.io');
const headers = () => ({ 'Content-Type': 'application/json', 'x-api-key': requireEnv('CREEM_API_KEY') });

export const productIdFor = (plan: PaidPlanId) => env(CREEM_PRODUCT_ENV[plan]);

export function planForProduct(productId: string | undefined | null): PaidPlanId | null {
  if (!productId) return null;
  return PAID_PLANS.find((p) => productIdFor(p) === productId) ?? null;
}

/** Creates a hosted Creem checkout and returns its URL. */
export async function createCheckout(input: {
  plan: PaidPlanId;
  email?: string;
  businessId?: string;
  scanId?: string;
  founding?: boolean;
}): Promise<string> {
  const productId = productIdFor(input.plan);
  if (!productId) throw new Error(`Creem product for "${input.plan}" is not configured (${CREEM_PRODUCT_ENV[input.plan]})`);
  const discount = env('CREEM_FOUNDING_DISCOUNT_CODE');
  const body: Record<string, unknown> = {
    product_id: productId,
    request_id: crypto.randomUUID(),
    success_url: `${appUrl()}/welcome?plan=${input.plan}`,
    metadata: { plan: input.plan, ...(input.businessId ? { businessId: input.businessId } : {}), ...(input.scanId ? { scanId: input.scanId } : {}) },
  };
  if (input.email) body.customer = { email: input.email };
  if (discount && FOUNDING_OFFER.enabled && input.plan === FOUNDING_OFFER.plan && input.founding !== false) body.discount_code = discount;
  const data = await fetchJson(`${baseUrl()}/v1/checkouts`, { method: 'POST', headers: headers(), body: JSON.stringify(body) }, 20_000);
  if (!data?.checkout_url) throw new Error('Creem did not return a checkout URL');
  return data.checkout_url as string;
}

/** "Manage billing" link for the client portal. */
export async function billingPortalLink(customerId: string): Promise<string> {
  const data = await fetchJson(`${baseUrl()}/v1/customers/billing`, { method: 'POST', headers: headers(), body: JSON.stringify({ customer_id: customerId }) }, 20_000);
  if (!data?.customer_portal_link) throw new Error('Creem did not return a billing portal link');
  return data.customer_portal_link as string;
}

/** Webhook signature: hex HMAC-SHA256 of the raw body with the webhook secret (header "creem-signature"). */
export function verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = crypto.createHmac('sha256', requireEnv('CREEM_WEBHOOK_SECRET')).update(rawBody).digest('hex');
  const a = Buffer.from(signature.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
