// Every plan, price and limit lives here (CLAUDE.md section 3). The UI and the server both read this file;
// nothing about plans is written anywhere else.

export type PlanId = 'free' | 'starter' | 'pro' | 'agency' | 'ltd';

/** Columns of the results table, in display order. */
export const COLUMNS = [
  'name',
  'category',
  'rating',
  'reviewCount',
  'city',
  'address',
  'hasWebsite',
  'website',
  'phone',
  'email',
  'whatsapp',
  'socialLinks',
  'runsMetaAds',
  'siteSpeed',
  'siteIssues',
  'whatsappButton',
  'booking',
  'emailVerified',
  'techStack',
] as const;
export type Column = (typeof COLUMNS)[number];

export const COLUMN_LABELS: Record<Column, string> = {
  name: 'Business',
  category: 'Category',
  rating: 'Rating',
  reviewCount: 'Reviews',
  city: 'City',
  hasWebsite: 'Has website',
  phone: 'Phone',
  website: 'Website',
  address: 'Address',
  email: 'Email',
  whatsapp: 'WhatsApp',
  socialLinks: 'Social links',
  runsMetaAds: 'Runs Meta ads',
  siteSpeed: 'Site speed',
  techStack: 'Tech stack',
  siteIssues: 'Site issues',
  whatsappButton: 'WhatsApp button',
  booking: 'Online booking',
  emailVerified: 'Email checked',
};

export type ExportKind = 'csv' | 'sheets' | 'ghl' | 'webhook' | 'whitelabel' | 'api';
export type EnrichKind = 'basic' | 'site' | 'ads' | 'verify' | 'tech';

export interface Plan {
  id: PlanId;
  name: string;
  /** Price per month in USD when paid monthly. 0 for Free and for the one-time Lifetime deal. */
  monthlyUsd: number;
  /** One-time price in USD (Lifetime deal only). */
  oneTimeUsd?: number;
  searchesPerDay: number;
  /** Shown instead of the number when the plan is sold as unlimited with a fair-use cap. */
  searchesLabel?: string;
  leadsPerMonth: number;
  leadsPerSearch: number;
  columns: readonly Column[];
  exports: readonly ExportKind[];
  enrichment: readonly EnrichKind[];
  /** Rows a plan may export in a calendar month. null means no cap. */
  exportRowsPerMonth: number | null;
  /** Other things the plan includes that are built, for the pricing table. */
  extras: readonly string[];
  /** Promised for this plan but not built yet. The pricing table marks these "coming soon". */
  soon: readonly string[];
  seats: number;
  subWorkspaces: boolean;
  /** Position on the upgrade ladder. A higher rank never has less than a lower one. */
  rank: number;
  /** Sold on the public pricing table (the Lifetime deal is only sold through its launch page). */
  listed: boolean;
}

/** Annual billing: pay for 12 months minus this many. */
export const ANNUAL_MONTHS_FREE = 2;

// Free shows the listing and every sales flag; contact details stay locked.
const FREE_COLUMNS: Column[] = [
  'name',
  'category',
  'rating',
  'reviewCount',
  'city',
  'address',
  'hasWebsite',
  'website',
  'runsMetaAds',
  'siteSpeed',
  'siteIssues',
  'whatsappButton',
  'booking',
];
const STARTER_COLUMNS: Column[] = [...FREE_COLUMNS, 'phone', 'email', 'whatsapp', 'socialLinks', 'emailVerified'];
const STARTER_EXTRAS = ['Emails checked: can the domain receive mail'];

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Free',
    monthlyUsd: 0,
    searchesPerDay: 5,
    leadsPerMonth: 150,
    leadsPerSearch: 30,
    columns: FREE_COLUMNS,
    exports: ['csv'],
    exportRowsPerMonth: 50,
    extras: [],
    soon: [],
    enrichment: ['basic', 'site', 'ads'],
    seats: 1,
    subWorkspaces: false,
    rank: 0,
    listed: true,
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    monthlyUsd: 8,
    searchesPerDay: 50,
    leadsPerMonth: 3000,
    leadsPerSearch: 60,
    columns: STARTER_COLUMNS,
    exports: ['csv', 'sheets'],
    exportRowsPerMonth: null,
    extras: STARTER_EXTRAS,
    soon: [],
    enrichment: ['basic', 'site', 'ads', 'verify'],
    seats: 1,
    subWorkspaces: false,
    rank: 1,
    listed: true,
  },
  ltd: {
    id: 'ltd',
    name: 'Lifetime deal',
    monthlyUsd: 0,
    oneTimeUsd: 59,
    searchesPerDay: 50,
    leadsPerMonth: 3000,
    leadsPerSearch: 60,
    columns: STARTER_COLUMNS,
    exports: ['csv', 'sheets'],
    exportRowsPerMonth: null,
    extras: STARTER_EXTRAS,
    soon: [],
    enrichment: ['basic', 'site', 'ads', 'verify'],
    seats: 1,
    subWorkspaces: false,
    rank: 1,
    listed: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    monthlyUsd: 20,
    searchesPerDay: 200,
    leadsPerMonth: 15000,
    leadsPerSearch: 60,
    columns: COLUMNS,
    exports: ['csv', 'sheets', 'ghl', 'webhook'],
    exportRowsPerMonth: null,
    extras: [],
    soon: ['Decision-maker names', 'HubSpot', 'Saved searches with weekly new-business alerts', 'New-business flag'],
    enrichment: ['basic', 'site', 'ads', 'verify', 'tech'],
    seats: 2,
    subWorkspaces: false,
    rank: 2,
    listed: true,
  },
  agency: {
    id: 'agency',
    name: 'Agency',
    monthlyUsd: 40,
    searchesPerDay: 1000,
    searchesLabel: 'Unlimited (fair use 1,000 a day)',
    leadsPerMonth: 60000,
    leadsPerSearch: 60,
    columns: COLUMNS,
    exports: ['csv', 'sheets', 'ghl', 'webhook', 'whitelabel', 'api'],
    exportRowsPerMonth: null,
    extras: ['White-label exports with your own name'],
    soon: ['Client reports', 'Sub-workspaces', 'Priority data refresh'],
    enrichment: ['basic', 'site', 'ads', 'verify', 'tech'],
    seats: 5,
    subWorkspaces: true,
    rank: 3,
    listed: true,
  },
};

/** Plans in the order they are shown and offered as upgrades. */
export const PLAN_LADDER: PlanId[] = ['free', 'starter', 'pro', 'agency'];

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && value in PLANS;
}

export function getPlan(id: string | null | undefined): Plan {
  return isPlanId(id) ? PLANS[id] : PLANS.free;
}

/** Price of a year when paid annually. */
export function annualUsd(plan: Plan): number {
  return plan.monthlyUsd * (12 - ANNUAL_MONTHS_FREE);
}

/** The cheapest plan above `current` that passes `test`, or null when no plan does. */
export function cheapestPlanWhere(current: Plan, test: (p: Plan) => boolean): Plan | null {
  for (const id of PLAN_LADDER) {
    const plan = PLANS[id];
    if (plan.rank > current.rank && test(plan)) return plan;
  }
  return null;
}
