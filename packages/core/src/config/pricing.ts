// Single source of truth for plans and prices. Safe to import from client components (no Node APIs).

export type PlanId = 'free' | 'audit' | 'starter' | 'growth';
export type PaidPlanId = Exclude<PlanId, 'free'>;

export interface Plan {
  id: PlanId;
  name: string;
  priceUsd: number;
  interval: 'one-time' | 'month' | null;
  tagline: string;
  features: string[];
  cta: string;
  highlighted?: boolean;
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Free AI Scan',
    priceUsd: 0,
    interval: null,
    tagline: 'See where you stand in 30 seconds.',
    features: [
      'Visibility score across 5 AI tools',
      'Top 3 competitors AI recommends instead of you',
      'Full report emailed to you',
    ],
    cta: 'Run my free AI scan',
  },
  audit: {
    id: 'audit',
    name: 'AI Visibility Audit',
    priceUsd: 49,
    interval: 'one-time',
    tagline: 'The full picture, and exactly what to fix.',
    features: [
      '30 buyer questions × all tracked AI tools',
      'Competitor breakdown',
      'Prioritised fix list (PDF)',
      '15-minute walkthrough video',
    ],
    cta: 'Get my audit',
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    priceUsd: 99,
    interval: 'month',
    tagline: 'We fix the foundations AI relies on.',
    features: [
      '1 location',
      '5 AI tools tracked weekly',
      'Foundation fixes: Google, Bing & Apple profiles, schema, directory consistency',
      'Review request automation',
      'Monthly report',
    ],
    cta: 'Start with Starter',
    highlighted: true,
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    priceUsd: 199,
    interval: 'month',
    tagline: 'Foundations plus ongoing content and citations.',
    features: [
      'Up to 3 locations',
      'Everything in Starter',
      '2 AI-optimised content pages per month',
      'Citation building on niche directories and lists',
      'Bi-weekly report',
    ],
    cta: 'Start with Growth',
  },
};

export const PLAN_ORDER: PlanId[] = ['free', 'audit', 'starter', 'growth'];
export const PAID_PLANS: PaidPlanId[] = ['audit', 'starter', 'growth'];

export const FOUNDING_OFFER = {
  enabled: true,
  slots: 10,
  plan: 'starter' as PaidPlanId,
  firstMonthUsd: 49,
  text: 'Founding offer: the first 10 clients get month 1 of Starter for $49.',
};

export const NO_CONTRACT_TEXT = 'No long contracts. Cancel anytime.';

export function formatPrice(plan: Plan): string {
  if (plan.priceUsd === 0) return '$0';
  return plan.interval === 'month' ? `$${plan.priceUsd}/month` : `$${plan.priceUsd} one-time`;
}

/** Env var name holding the Creem product id for each paid plan. */
export const CREEM_PRODUCT_ENV: Record<PaidPlanId, string> = {
  audit: 'CREEM_PRODUCT_AUDIT',
  starter: 'CREEM_PRODUCT_STARTER',
  growth: 'CREEM_PRODUCT_GROWTH',
};
