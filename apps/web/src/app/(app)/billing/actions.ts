'use server';

import { redirect } from 'next/navigation';
import { isPlanId } from '@velox/core/config';
import { billingConfigured, cancelSubscription, createCheckout, customerPortalUrl, productIdFor, type Interval } from '@velox/core/billing';
import { requireUser } from '@/lib/user';

const back = (kind: 'notice' | 'problem', text: string) => redirect(`/billing?${kind}=${encodeURIComponent(text)}`);

/** Opens Creem's checkout for a plan. The plan changes when Creem's webhook arrives, not here. */
export async function startCheckout(formData: FormData) {
  const user = await requireUser();
  const planId = formData.get('planId');
  const interval: Interval = formData.get('interval') === 'year' ? 'year' : 'month';
  if (!isPlanId(planId) || planId === 'free') return;
  if (user.role === 'member') back('problem', 'Your plan is managed by the owner of your workspace.');
  if (!billingConfigured() || !productIdFor(planId, interval)) back('problem', 'Card checkout is not open yet. Please try again soon.');

  let url: string;
  try {
    url = await createCheckout(user, planId, interval);
  } catch (err) {
    console.error('[billing] checkout failed:', err instanceof Error ? err.message : err);
    return back('problem', 'The checkout could not be opened. Please try again.');
  }
  redirect(url);
}

/** Creem's page for card changes and invoices. */
export async function openPortal() {
  const user = await requireUser();
  if (!user.creemCustomerId) back('problem', 'There is no payment on this account yet.');
  let url: string;
  try {
    url = await customerPortalUrl(user.creemCustomerId!);
  } catch (err) {
    console.error('[billing] portal failed:', err instanceof Error ? err.message : err);
    return back('problem', 'The billing page could not be opened. Please try again.');
  }
  redirect(url);
}

/** One-click cancel. The plan stays until the end of the paid period. */
export async function cancelPlan() {
  const user = await requireUser();
  try {
    await cancelSubscription(user);
  } catch (err) {
    console.error('[billing] cancel failed:', err instanceof Error ? err.message : err);
    return back('problem', 'The subscription could not be cancelled here. Use "Card and invoices" or write to us and we will cancel it for you.');
  }
  back('notice', 'Your subscription is cancelled. You keep the plan until the end of the period you paid for.');
}
