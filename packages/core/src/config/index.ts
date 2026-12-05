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
