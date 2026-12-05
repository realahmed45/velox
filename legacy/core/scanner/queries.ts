import { DEFAULT_QUERY_TEMPLATES, EXTENDED_QUERY_TEMPLATES } from '../config/index';
import { ScanQuery } from '../models/index';

export function renderTemplate(template: string, niche: string, city: string): string {
  return template.replace(/\{niche\}/g, niche.trim()).replace(/\{city\}/g, city.trim());
}

/**
 * Section 6.2. Active ScanQuery templates for the niche (or "*") come first, then the defaults,
 * then the extended list. `own` (a client's targetQueries) is placed before everything.
 */
export async function buildQueries(niche: string, city: string, count: number, own: string[] = []): Promise<string[]> {
  const custom = await ScanQuery.find({ active: true, niche: { $in: [niche.toLowerCase().trim(), '*'] } })
    .sort({ createdAt: 1 })
    .lean();
  const templates = [...custom.map((q) => q.template), ...DEFAULT_QUERY_TEMPLATES, ...EXTENDED_QUERY_TEMPLATES];
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (q: string) => {
    const key = q.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || seen.has(key) || out.length >= count) return;
    seen.add(key);
    out.push(q.trim());
  };
  own.forEach(push);
  templates.forEach((t) => push(renderTemplate(t, niche, city)));
  return out;
}
