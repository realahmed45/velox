import { SCAN_CONFIG } from '../config/index';

const GENERIC_WORDS = new Set(
  `the a an and of at in for by to co company ltd limited llc llp inc plc pllc pc pa corp group practice practices
  centre center clinic clinics dental dentist dentists dentistry surgery surgeries medical health healthcare care
  law lawyer lawyers legal solicitor solicitors attorney attorneys firm associates partners office offices
  real estate realty realtor realtors agent agents agency properties property homes
  services service studio studios salon spa shop store restaurant cafe bar hotel
  dr doctor doctors mr mrs ms`
    .split(/\s+/)
    .filter(Boolean),
);

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeDomain(input?: string | null): string {
  if (!input) return '';
  let s = input.trim().toLowerCase();
  if (!s) return '';
  try {
    if (!/^[a-z]+:\/\//.test(s)) s = `http://${s}`;
    return new URL(s).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function coreTokens(normalized: string, extraGeneric: Set<string>): string[] {
  return normalized.split(' ').filter((t) => t && !GENERIC_WORDS.has(t) && !extraGeneric.has(t));
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

const ratio = (a: string, b: string) => {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
};

/**
 * Token-set similarity (0–1) between two business names, ignoring generic words and the city.
 * "Smile Dental Care Manchester" vs "Smile Dental" → 1.0; "Smile Dental" vs "Bright Dental" → low.
 */
export function nameSimilarity(a: string, b: string, city = ''): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const cityTokens = new Set(normalizeName(city).split(' ').filter(Boolean));
  const ta = [...new Set(coreTokens(na, cityTokens))].sort();
  const tb = [...new Set(coreTokens(nb, cityTokens))].sort();
  // Names made only of generic words ("The Dental Clinic") can only match exactly.
  if (!ta.length || !tb.length) return ratio(na, nb) >= 0.95 ? 1 : 0;

  const setB = new Set(tb);
  const inter = ta.filter((t) => setB.has(t));
  const setI = new Set(inter);
  const onlyA = ta.filter((t) => !setI.has(t));
  const onlyB = tb.filter((t) => !setI.has(t));

  if (!inter.length) {
    // No shared distinctive word: allow only near-identical spellings (typos, missing spaces).
    return ratio(ta.join(''), tb.join(''));
  }
  // A single short shared token ("a1", "dr") is not enough evidence on its own.
  const distinctive = inter.some((t) => t.length >= 4) || inter.length >= 2;
  if (!distinctive) return ratio(ta.join(' '), tb.join(' '));

  const base = inter.join(' ');
  const sa = [base, onlyA.join(' ')].filter(Boolean).join(' ');
  const sb = [base, onlyB.join(' ')].filter(Boolean).join(' ');
  return Math.max(ratio(base, sa), ratio(base, sb), ratio(sa, sb));
}

export interface TargetIdentity {
  name: string;
  domain?: string | null;
  city?: string | null;
}
export interface RecommendedItem {
  name: string;
  domain?: string | null;
  rank: number;
}

export function isSameBusiness(target: TargetIdentity, item: { name: string; domain?: string | null }): boolean {
  const td = normalizeDomain(target.domain);
  if (td && normalizeDomain(item.domain) === td) return true;
  return nameSimilarity(target.name, item.name, target.city ?? '') >= SCAN_CONFIG.matchThreshold;
}

/** Section 6.4: is the target mentioned in this answer, and at what rank? */
export function matchTarget(
  target: TargetIdentity,
  recommended: RecommendedItem[],
  citations: string[],
): { targetMentioned: boolean; targetRank: number | null } {
  const hit = recommended.find((r) => isSameBusiness(target, r));
  if (hit) return { targetMentioned: true, targetRank: hit.rank ?? null };
  const td = normalizeDomain(target.domain);
  if (td && citations.some((c) => normalizeDomain(c) === td)) return { targetMentioned: true, targetRank: null };
  return { targetMentioned: false, targetRank: null };
}
