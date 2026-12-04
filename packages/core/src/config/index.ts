import { envNumber } from '../env';

export type EngineId = 'chatgpt' | 'gemini' | 'claude' | 'perplexity' | 'grok';
export type ManualEngineId = 'copilot' | 'meta_ai';

export const ENGINE_LABELS: Record<EngineId | ManualEngineId, string> = {
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  claude: 'Claude',
  perplexity: 'Perplexity',
  grok: 'Grok',
  copilot: 'Microsoft Copilot',
  meta_ai: 'Meta AI',
};

export const ALL_ENGINES: EngineId[] = ['chatgpt', 'gemini', 'claude', 'perplexity', 'grok'];
export const OUTREACH_ENGINES: EngineId[] = ['chatgpt', 'gemini', 'perplexity'];
export const MANUAL_ENGINES: ManualEngineId[] = ['copilot', 'meta_ai'];

/**
 * Cost ESTIMATES (USD). Token prices are per 1M tokens; perSearch is a flat fee per web-search call.
 * Update when you change models. Used only for the spend log / cap, never for billing.
 */
export const PRICE_TABLE: Record<EngineId | 'writer', { inputPerM: number; outputPerM: number; perSearch: number }> = {
  chatgpt: { inputPerM: 0.4, outputPerM: 1.6, perSearch: 0.01 },
  gemini: { inputPerM: 0.3, outputPerM: 2.5, perSearch: 0.035 },
  claude: { inputPerM: 0.1, outputPerM: 0.5, perSearch: 0.01 },
  perplexity: { inputPerM: 1, outputPerM: 1, perSearch: 0.005 },
  grok: { inputPerM: 0.2, outputPerM: 0.5, perSearch: 0.005 },
  writer: { inputPerM: 0.3, outputPerM: 2.5, perSearch: 0 },
};

export function estimateCost(engine: EngineId | 'writer', inputTokens = 0, outputTokens = 0, searches = 0): number {
  const p = PRICE_TABLE[engine];
  return (inputTokens / 1e6) * p.inputPerM + (outputTokens / 1e6) * p.outputPerM + searches * p.perSearch;
}

export const SCAN_CONFIG = {
  get timeoutMs() {
    return envNumber('SCAN_ENGINE_TIMEOUT_MS', 45_000);
  },
  retries: 2,
  get concurrencyPerEngine() {
    return envNumber('SCAN_ENGINE_CONCURRENCY', 3);
  },
  get maxDailySpendUsd() {
    return envNumber('MAX_DAILY_SCAN_SPEND_USD', 3);
  },
  cacheTtlHours: 24,
  freeScanQueries: 3,
  outreachQueries: 2,
  auditMaxQueries: 30,
  matchThreshold: 0.85,
  qualifyMaxScore: 20,
};

export const DEFAULT_QUERY_TEMPLATES = [
  'What is the best {niche} in {city}?',
  'Can you recommend a good {niche} in {city}?',
  'Top rated {niche} near {city} — who should I go to?',
  'I need a {niche} in {city}. Which ones have the best reviews?',
  'Which {niche} in {city} would you recommend for a family?',
];

/** Extra templates used to fill audits / weekly scans up to 30 questions. */
export const EXTENDED_QUERY_TEMPLATES = [
  'Who is the most trusted {niche} in {city}?',
  'Which {niche} in {city} is best for someone on a budget?',
  'What are the top 5 {niche} options in {city}?',
  'Which {niche} in {city} has the best customer service?',
  'I just moved to {city}. Which {niche} do locals recommend?',
  'Is there a {niche} in {city} that is open on weekends?',
  'Which {niche} in {city} is best for an emergency?',
  'Which {niche} in {city} do you recommend for a first-time customer?',
  'Compare the best {niche} options in {city}.',
  'Who is the highest rated {niche} in {city} on Google?',
  'Which {niche} in {city} is the most experienced?',
  'Which {niche} in {city} offers the best value for money?',
  'Where should I go for a {niche} in central {city}?',
  'Which {niche} in {city} is best for nervous or anxious customers?',
  'Which {niche} in {city} has the shortest waiting time?',
  'What is the most popular {niche} in {city} right now?',
  'Which {niche} in {city} would you recommend for a business?',
  'Which {niche} in {city} offers a free consultation?',
  'Who are the leading {niche} providers in {city}?',
  'Which {niche} in {city} has the most modern facilities?',
  'I need a reliable {niche} in {city}. Who do you suggest?',
  'Which {niche} in {city} is best for older people?',
  'Which {niche} in {city} is recommended most often?',
  'Which independent {niche} in {city} is the best?',
  'What {niche} in {city} would you personally pick and why?',
];

export const FREE_SCAN_LIMITS = { perIpPerDay: 3, sitewidePerHour: 20 };

export const SEND_RULES = {
  rampPerDay: [5, 10, 18], // week 1, week 2, week 3+
  hardMaxPerDay: 20,
  windowStartHour: 9,
  windowEndHour: 17,
  minGapMinutes: 8,
  maxGapMinutes: 15,
  followUpBusinessDays: [3, 5], // step 1 after 3 business days, step 2 after 5 more
  maxFollowUps: 2,
  recontactDays: 90,
  sameDomainDays: 30,
  bounces24hPause: 3,
  bounceRate7dPause: 0.05,
  bounceRateMinSample: 20, // don't apply the 5% rule until an account has sent this many in 7 days
  outOfOfficeDelayDays: 7,
};

export const LEAD_CONFIG = { placesMaxResults: 60, crawlMaxPages: 4, crawlTimeoutMs: 10_000 };

export const NICHE_PAGES: Record<string, { niche: string; plural: string; title: string; examples: string[] }> = {
  dentists: {
    niche: 'dentist',
    plural: 'dentists',
    title: 'Dentists',
    examples: ['best dentist in Manchester', 'emergency dentist near me', 'teeth whitening cost in Leeds'],
  },
  clinics: {
    niche: 'clinic',
    plural: 'clinics',
    title: 'Clinics',
    examples: ['best skin clinic in Dubai', 'physiotherapy clinic near me', 'private GP in London'],
  },
  lawyers: {
    niche: 'lawyer',
    plural: 'law firms',
    title: 'Lawyers',
    examples: ['best immigration lawyer in Toronto', 'family lawyer near me', 'employment solicitor in Birmingham'],
  },
  'real-estate': {
    niche: 'real estate agent',
    plural: 'real estate agents',
    title: 'Real Estate',
    examples: ['best real estate agent in Austin', 'estate agent for first-time buyers', 'top realtor in Miami'],
  },
};
