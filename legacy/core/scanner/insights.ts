// What a finished scan tells us: per-engine totals, the sources AI leaned on, and the prioritised fix list.
// Shared by the PDF reports (worker) and the personal report page (web).
import type { BusinessDoc, ScanDoc } from '../models/types';
import { normalizeDomain } from './match';

export interface EngineRow {
  engine: string;
  mentions: number;
  total: number;
}

export function engineRows(scan: ScanDoc): EngineRow[] {
  const map = new Map<string, EngineRow>();
  for (const r of scan.results) {
    if (r.error) continue;
    const row = map.get(r.engine) ?? { engine: r.engine, mentions: 0, total: 0 };
    row.total++;
    if (r.targetMentioned) row.mentions++;
    map.set(r.engine, row);
  }
  return [...map.values()];
}

/** Websites the AI tools leaned on most (excluding the business itself and search-redirect links). */
export function topSources(scan: ScanDoc, ownDomain: string): Array<{ domain: string; count: number }> {
  const counts = new Map<string, number>();
  for (const r of scan.results) {
    const seen = new Set<string>();
    for (const c of r.citations ?? []) {
      const d = normalizeDomain(c);
      if (!d || d === ownDomain || seen.has(d) || /vertexaisearch|google\.com$|bing\.com$/.test(d)) continue;
      seen.add(d);
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }
  }
  return [...counts.entries()].map(([domain, count]) => ({ domain, count })).sort((a, b) => b.count - a.count).slice(0, 10);
}

/** Prioritised fix list, ordered by what the scan data says is missing. Facts only, no guarantees. */
export function fixList(scan: ScanDoc, business: BusinessDoc, engines: EngineRow[], sources: Array<{ domain: string }>): Array<{ title: string; why: string; how: string }> {
  const missing = (id: string) => {
    const e = engines.find((x) => x.engine === id);
    return !!e && e.mentions === 0;
  };
  const weak = (id: string) => {
    const e = engines.find((x) => x.engine === id);
    return !!e && e.mentions / Math.max(1, e.total) < 0.34;
  };
  const fixes: Array<{ title: string; why: string; how: string; weight: number }> = [];
  fixes.push({
    title: 'Complete your Google Business Profile',
    why: weak('gemini') ? `Gemini (which is grounded on Google Search) mentioned you in ${engines.find((e) => e.engine === 'gemini')?.mentions ?? 0} of ${engines.find((e) => e.engine === 'gemini')?.total ?? 0} answers.` : 'It is the single most-used source of local business facts.',
    how: 'Fill in every field: the most specific primary category, all services with descriptions, opening hours, 10+ real photos, and answers to common questions.',
    weight: weak('gemini') ? 10 : 6,
  });
  fixes.push({
    title: 'Claim and complete Bing Places for Business',
    why: missing('chatgpt') || weak('chatgpt') ? `ChatGPT search and Microsoft Copilot draw on Bing. ChatGPT mentioned you in ${engines.find((e) => e.engine === 'chatgpt')?.mentions ?? 0} of ${engines.find((e) => e.engine === 'chatgpt')?.total ?? 0} answers.` : 'ChatGPT search and Microsoft Copilot draw on Bing data.',
    how: 'Create or claim the listing at bingplaces.com, import from Google where possible, verify it, and make name, address, phone and website match Google exactly.',
    weight: weak('chatgpt') ? 9 : 5,
  });
  if (sources.length) {
    fixes.push({
      title: 'Get listed on the pages AI is already citing',
      why: `For these questions the AI tools relied most on: ${sources.slice(0, 5).map((x) => x.domain).join(', ')}.`,
      how: 'Check whether you appear on each of these sites. Where you do not, claim or request a genuine listing with accurate details. Real listings only.',
      weight: weak('perplexity') || weak('claude') || weak('grok') ? 9 : 7,
    });
  }
  fixes.push({
    title: 'Make name, address and phone identical everywhere',
    why: 'AI tools cross-check business facts across directories. Mismatches reduce confidence that a business is real and current.',
    how: 'Audit the top 15 directories for your niche and country, then correct each listing to match your Google profile exactly.',
    weight: 6,
  });
  fixes.push({
    title: 'Add structured data (schema) to your website',
    why: business.website ? 'Schema tells AI crawlers exactly what you do, where, and for whom.' : 'No website was provided for this scan. A crawlable website is the foundation for everything else.',
    how: 'Add LocalBusiness (your niche subtype), Service and FAQPage markup. Add review markup only for genuine first-party reviews shown on the page.',
    weight: business.website ? 5 : 8,
  });
  fixes.push({
    title: 'Answer your customers\' top questions on your site',
    why: `The questions in this report (for example "${scan.queries[0] ?? ''}") are what buyers ask. Pages that answer them plainly are the ones AI quotes.`,
    how: 'Publish an FAQ section and short pages that answer each question directly: prices, timings, areas covered, what to expect.',
    weight: 5,
  });
  fixes.push({
    title: 'Strengthen your About and expertise page',
    why: 'Named people, qualifications, years in business and memberships are the trust signals AI looks for when choosing who to recommend.',
    how: 'List the team with credentials and registration numbers, years in business, awards and memberships, and every location with its full address.',
    weight: 4,
  });
  fixes.push({
    title: 'Ask real customers for reviews, consistently',
    why: 'Several questions were about "best reviewed" businesses. Recent, genuine reviews are a strong recommendation signal.',
    how: 'Send a short after-visit message with your direct Google review link. Never offer incentives and never post reviews yourself.',
    weight: 4,
  });
  fixes.push({
    title: 'Publish llms.txt and keep service pages crawlable',
    why: 'AI crawlers need plain text. Information that lives only in images or scripts is invisible to them.',
    how: 'Add /llms.txt summarising the business, services and locations, and check each service page has real text and is not blocked in robots.txt.',
    weight: 3,
  });
  return fixes.sort((a, b) => b.weight - a.weight);
}
