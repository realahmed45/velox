// Business rules in one place. Prices of SaaS tools are NOT here: they come from data/agencies_tools.csv.

/** Who we want (briefing Section 1 and 2.2 step 2). */
export const TARGET = {
  idealMinStaff: 40,
  idealMaxStaff: 80,
  /** Auto-skip outside this range. */
  skipBelowStaff: 30,
  skipAboveStaff: 120,
  /** Qualify only when the replaceable software bill is at least about this much per month. */
  minReplaceableMonthlyUsd: 1500,
};

/** VELOX pricing (briefing Section 1). */
export const VELOX_PRICING = {
  feeShareOfReplacedBill: 0.25,
  minMonthlyUsd: 399,
  setupMinUsd: 2000,
  setupMaxUsd: 5000,
};

/** Monthly fee for a given replaceable bill: 25% of it, never under the minimum. */
export const veloxFee = (replaceableMonthlyUsd: number) => Math.max(VELOX_PRICING.minMonthlyUsd, Math.round(replaceableMonthlyUsd * VELOX_PRICING.feeShareOfReplacedBill));

/** Sending rules (briefing Section 2.3). Enforced in code, not left to the operator. */
export const SEND_RULES = {
  rampPerDay: [5, 10, 18], // week 1, week 2, week 3+
  hardMaxPerDay: 20,
  windowStartHour: 9,
  windowEndHour: 17,
  minGapMinutes: 8,
  maxGapMinutes: 15,
  followUpBusinessDays: [4, 6], // follow-up 1 after 4 business days, follow-up 2 after 6 more
  maxFollowUps: 2,
  recontactDays: 90,
  sameDomainDays: 30,
  bounces24hPause: 3,
  bounceRate7dPause: 0.05,
  bounceRateMinSample: 20, // the 5% rule needs at least this many sends in 7 days to mean anything
  outOfOfficeDelayDays: 7,
};

/** Polite crawling limits for agency websites. */
export const LEAD_CONFIG = { placesMaxResults: 60, crawlMaxPages: 4, crawlTimeoutMs: 10_000, requestGapMs: 1500 };

/**
 * Rough Gemini cost per 1M tokens (USD), only for the spend line on the dashboard. Update when the model changes.
 * Not verified against the current price list.
 */
export const WRITER_PRICE = { inputPerM: 0.3, outputPerM: 2.5 };
export const estimateWriterCost = (inputTokens = 0, outputTokens = 0) => (inputTokens / 1e6) * WRITER_PRICE.inputPerM + (outputTokens / 1e6) * WRITER_PRICE.outputPerM;

// ── Research engine (Phase 2) ────────────────────────────────────────────────
/** Polite limits for DNS lookups and page loads (briefing 2.2 step 3.5: 1–2 seconds apart per domain). */
export const RESEARCH = {
  userAgent: 'Mozilla/5.0 (compatible; VeloxResearchBot/1.0; +https://velox.click)',
  dnsGapMs: 1000,
  webGapMs: 1500,
  pageTimeoutMs: 25_000,
  settleMs: 2500,
  maxPages: 8,
  maxJobPosts: 3,
  /** One agency may never take longer than this; the job fails and is tried once more. */
  agencyTimeoutMs: 6 * 60_000,
  /** Subdomains whose CNAME often points at a SaaS vendor. */
  subdomains: ['help', 'support', 'portal', 'book', 'status', 'go', 'docs', 'kb', 'desk', 'reports', 'info', 'hub'],
  /** DKIM selectors worth a lookup. A hit only counts when the record points at the vendor's own domain. */
  dkimSelectors: ['k1', 'k2', 'k3', 's1', 's2', 'google', 'selector1', 'selector2', 'zendesk1', 'zendesk2', 'intercom', 'mte1'],
  /** How many agencies autopilot researches per day, and how many paid Places searches it may run per day. */
  researchPerDay: 40,
  placesSearchesPerDay: 4,
};

export type ToolGroup =
  | 'project'
  | 'time'
  | 'resource'
  | 'crm'
  | 'marketing_automation'
  | 'helpdesk'
  | 'scheduling'
  | 'forms'
  | 'esign'
  | 'social'
  | 'reporting'
  | 'automation'
  | 'email_marketing'
  | 'wiki'
  | 'chat'
  | 'video'
  | 'approvals'
  | 'seo'
  | 'accounting'
  | 'office'
  | 'password'
  | 'other';

/** Category text from the CSV → one group. First match wins. */
const GROUP_PATTERNS: Array<[RegExp, ToolGroup]> = [
  [/project|issue/i, 'project'],
  [/time track/i, 'time'],
  [/resource/i, 'resource'],
  [/marketing automation/i, 'marketing_automation'],
  [/crm/i, 'crm'],
  [/helpdesk|live chat/i, 'helpdesk'],
  [/schedul.*social|social/i, 'social'],
  [/schedul/i, 'scheduling'],
  [/form|survey/i, 'forms'],
  [/sign|proposal/i, 'esign'],
  [/report|dashboard|bi\b/i, 'reporting'],
  [/automation/i, 'automation'],
  [/email marketing/i, 'email_marketing'],
  [/wiki|docs/i, 'wiki'],
  [/team chat/i, 'chat'],
  [/video/i, 'video'],
  [/approval|proof/i, 'approvals'],
  [/seo/i, 'seo'],
  [/account|invoic/i, 'accounting'],
  [/office|workspace|email \//i, 'office'],
  [/password/i, 'password'],
];
export const toolGroup = (category: string): ToolGroup => GROUP_PATTERNS.find(([p]) => p.test(category))?.[1] ?? 'other';

/**
 * How many seats a tool needs, as a share of headcount (briefing 2.2 step 4).
 * These shares are working assumptions, not measured figures. `min` is the smallest sensible team.
 */
export const SEAT_RULES: Record<ToolGroup, { low: number; base: number; high: number; min: number; who: string }> = {
  project: { low: 0.9, base: 1, high: 1, min: 3, who: 'all staff' },
  time: { low: 0.7, base: 0.85, high: 1, min: 3, who: 'billable staff' },
  resource: { low: 0.7, base: 0.85, high: 1, min: 3, who: 'scheduled staff' },
  crm: { low: 0.1, base: 0.12, high: 0.15, min: 2, who: 'sales, new business and account managers' },
  marketing_automation: { low: 0.03, base: 0.05, high: 0.08, min: 1, who: 'marketing team' },
  helpdesk: { low: 0.03, base: 0.05, high: 0.08, min: 2, who: 'support staff' },
  scheduling: { low: 0.1, base: 0.15, high: 0.25, min: 2, who: 'people who book calls' },
  forms: { low: 0.03, base: 0.05, high: 0.08, min: 1, who: 'form builders' },
  esign: { low: 0.05, base: 0.1, high: 0.15, min: 2, who: 'people who send proposals and contracts' },
  social: { low: 0.05, base: 0.08, high: 0.12, min: 1, who: 'social media team' },
  reporting: { low: 0.3, base: 0.5, high: 0.8, min: 5, who: 'client accounts (about one per two staff)' },
  automation: { low: 0.02, base: 0.03, high: 0.05, min: 1, who: 'automation builders' },
  email_marketing: { low: 0.02, base: 0.03, high: 0.05, min: 1, who: 'marketing team' },
  wiki: { low: 0.8, base: 1, high: 1, min: 3, who: 'all staff' },
  chat: { low: 1, base: 1, high: 1, min: 3, who: 'all staff' },
  video: { low: 0.2, base: 0.3, high: 0.5, min: 2, who: 'people who record walkthroughs' },
  approvals: { low: 0.1, base: 0.15, high: 0.25, min: 2, who: 'reviewers' },
  seo: { low: 0.05, base: 0.1, high: 0.15, min: 1, who: 'SEO team' },
  accounting: { low: 0.03, base: 0.05, high: 0.08, min: 1, who: 'finance team' },
  office: { low: 1, base: 1, high: 1, min: 3, who: 'all staff' },
  password: { low: 1, base: 1, high: 1, min: 3, who: 'all staff' },
  other: { low: 0.1, base: 0.2, high: 0.3, min: 1, who: 'part of the team' },
};

/**
 * What is in the Phase 1 offer (the table in briefing Section 1) and what we install instead.
 * Tools not listed here are "later, optional" or "never replace". The briefing wins over the CSV's own
 * replacement column (for example Calendly → Easy!Appointments, because Cal.com went closed source).
 */
export const PHASE1_OFFER: Array<{ match: RegExp; replacement: string }> = [
  { match: /^(clickup|asana|monday|teamwork)/i, replacement: 'OpenProject or Plane (free edition)' },
  { match: /^(harvest(?! forecast)|toggl|clockify)/i, replacement: 'solidtime or Kimai' },
  { match: /^(hubspot sales|pipedrive)/i, replacement: 'Twenty CRM (EspoCRM if lighter)' },
  { match: /^(help ?scout|zendesk|intercom|freshdesk)/i, replacement: 'Chatwoot, Zammad or FreeScout' },
  { match: /^(pandadoc|docusign)/i, replacement: 'Documenso' },
  { match: /^(typeform|jotform)/i, replacement: 'Formbricks' },
  { match: /^calendly/i, replacement: 'Easy!Appointments' },
  { match: /^(zapier|make)\b/i, replacement: 'Activepieces' },
  { match: /^(nordpass|1password)/i, replacement: 'Vaultwarden' },
  { match: /^(notion|confluence)/i, replacement: 'BookStack' },
  { match: /^mailchimp/i, replacement: 'listmonk + Amazon SES' },
];
/** Never replaced, whatever the CSV says (briefing Section 1). */
export const NEVER_REPLACE = /google workspace|microsoft 365|office 365|xero|quickbooks|payroll|semrush|ahrefs|figma|adobe|canva/i;

export type Offer = 'phase1' | 'later' | 'never';
export function offerFor(toolName: string, csvReplacementType = ''): { offer: Offer; replacement: string } {
  if (NEVER_REPLACE.test(toolName) || /do not replace/i.test(csvReplacementType)) return { offer: 'never', replacement: '' };
  const hit = PHASE1_OFFER.find((o) => o.match.test(toolName));
  return hit ? { offer: 'phase1', replacement: hit.replacement } : { offer: 'later', replacement: '' };
}

/** Tools almost every agency has. When none is detected in the group, one typical choice is added as "assumed". */
export const ASSUMED_TOOLS: Array<{ group: ToolGroup; toolKey: string }> = [
  { group: 'project', toolKey: 'clickup' },
  { group: 'time', toolKey: 'harvest' },
];
