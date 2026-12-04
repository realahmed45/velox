/** @jsxRuntime automatic @jsxImportSource react */
import { renderToBuffer, Text, View } from '@react-pdf/renderer';
import { ENGINE_LABELS } from '@velox/core/config';
import { PLANS } from '@velox/core/config/pricing';
import type { BusinessDoc, ScanDoc } from '@velox/core/models/types';
import { normalizeDomain } from '@velox/core/scanner/match';
import { C, fmtDate, s, safe, Shell, Stat, Table } from './theme';

const label = (engine: string) => (ENGINE_LABELS as Record<string, string>)[engine] ?? engine;

interface EngineRow {
  engine: string;
  mentions: number;
  total: number;
}

function engineRows(scan: ScanDoc): EngineRow[] {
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
function topSources(scan: ScanDoc, ownDomain: string): Array<{ domain: string; count: number }> {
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
function fixList(scan: ScanDoc, business: BusinessDoc, engines: EngineRow[], sources: Array<{ domain: string }>): Array<{ title: string; why: string; how: string }> {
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

export async function renderScanReport(input: { scan: ScanDoc; business: BusinessDoc; kind: 'free' | 'audit' }): Promise<Buffer> {
  const { scan, business, kind } = input;
  const engines = engineRows(scan);
  const sources = topSources(scan, normalizeDomain(business.website || business.domain));
  const title = kind === 'audit' ? 'AI Visibility Audit' : 'AI Visibility Report';
  const example = scan.results.find((r) => !r.error && !r.targetMentioned && r.recommended.length > 0) ?? scan.results.find((r) => !r.error);
  const engineIds = [...new Set(scan.results.filter((r) => !r.error).map((r) => r.engine))];
  const audit = PLANS.audit;
  const starter = PLANS.starter;

  const doc = (
    <Shell title={`${title} - ${business.name}`} meta={`${title} - ${fmtDate(scan.createdAt)}`}>
      <Text style={s.h1}>{safe(business.name)}</Text>
      <Text style={s.sub}>
        {safe(`${business.niche} in ${business.city}`)} - {scan.queries.length} buyer questions asked across {engineIds.length} AI tools
      </Text>

      <View style={s.statRow}>
        <Stat value={`${scan.score}/100`} label="AI visibility score" />
        <Stat value={`${scan.mentions} of ${scan.total}`} label="AI answers that mention you" />
        <Stat value={scan.avgRank ? `#${scan.avgRank}` : 'n/a'} label="Average position when mentioned" last />
      </View>
      <Text style={s.small}>
        Score = the share of AI answers that named your business. AI answers change from day to day, so treat this as a snapshot, not a ranking.
      </Text>

      <Text style={s.h2}>By AI tool</Text>
      <Table
        columns={[{ label: 'AI tool', flex: 3 }, { label: 'Mentioned you', flex: 2, align: 'right' }, { label: 'Share', flex: 1, align: 'right' }]}
        rows={engines.map((e) => [label(e.engine), `${e.mentions} of ${e.total} answers`, `${Math.round((100 * e.mentions) / Math.max(1, e.total))}%`])}
      />
      {kind === 'free' && <Text style={[s.small, { marginTop: 4 }]}>Microsoft Copilot and Meta AI have no public API; we spot-check them by hand for clients.</Text>}

      <Text style={s.h2}>Who AI recommends instead</Text>
      {scan.competitors.length ? (
        <Table
          columns={[{ label: '#', flex: 0.5 }, { label: 'Business', flex: 5 }, { label: 'Mentions', flex: 1.5, align: 'right' }]}
          rows={scan.competitors.slice(0, 10).map((c, i) => [String(i + 1), c.name, `${c.mentions} of ${scan.total}`])}
        />
      ) : (
        <Text style={s.p}>The AI tools did not consistently name other businesses for these questions.</Text>
      )}

      <Text style={s.h2}>Question by question</Text>
      <Table
        columns={[{ label: 'Question', flex: 6 }, ...engineIds.map((e) => ({ label: label(e).slice(0, 10), flex: 1.6, align: 'center' as const }))]}
        rows={scan.queries.map((q) => [
          q,
          ...engineIds.map((e) => {
            const r = scan.results.find((x) => x.query === q && x.engine === e);
            return !r || r.error ? '-' : r.targetMentioned ? 'Yes' : 'No';
          }),
        ])}
      />

      {example && (
        <View wrap={false}>
          <Text style={s.h2}>Example answer</Text>
          <Text style={[s.small, { marginBottom: 4 }]}>
            {safe(label(example.engine))} was asked: &quot;{safe(example.query)}&quot;
          </Text>
          <View style={{ backgroundColor: C.tint, padding: 10, borderLeftWidth: 2, borderLeftColor: C.gold }}>
            <Text style={{ fontSize: 9 }}>{safe(example.answerText.replace(/[*#_`]/g, '').slice(0, kind === 'audit' ? 1400 : 800))}...</Text>
          </View>
        </View>
      )}

      {sources.length > 0 && (
        <View wrap={false}>
          <Text style={s.h2}>Sources the AI tools relied on</Text>
          <Table columns={[{ label: 'Website', flex: 5 }, { label: 'Answers citing it', flex: 2, align: 'right' }]} rows={sources.map((x) => [x.domain, String(x.count)])} />
        </View>
      )}

      {kind === 'audit' ? (
        <View break>
          <Text style={s.h1}>Prioritised fix list</Text>
          <Text style={s.sub}>Ordered by what this scan shows is holding you back. Work from the top.</Text>
          {fixList(scan, business, engines, sources).map((f, i) => (
            <View key={i} wrap={false} style={{ marginBottom: 12, borderLeftWidth: 3, borderLeftColor: C.gold, paddingLeft: 10 }}>
              <Text style={[s.bold, { fontSize: 11, lineHeight: 1.3, color: C.ink }]}>
                {i + 1}. {safe(f.title)}
              </Text>
              <Text style={{ marginTop: 2 }}>
                <Text style={s.bold}>Why: </Text>
                {safe(f.why)}
              </Text>
              <Text style={{ marginTop: 2 }}>
                <Text style={s.bold}>What to do: </Text>
                {safe(f.how)}
              </Text>
            </View>
          ))}
          <Text style={s.small}>
            No one can honestly guarantee a specific AI answer. These fixes improve the signals AI tools rely on; we measure the effect with weekly re-scans.
          </Text>
          <View style={s.callout} wrap={false}>
            <Text style={s.calloutTitle}>Want us to do this for you?</Text>
            <Text style={s.calloutText}>
              {safe(`${starter.name} ($${starter.priceUsd}/month, cancel anytime): we carry out the foundation fixes, track your score every week across 5 AI tools and report monthly. velox.click/pricing`)}
            </Text>
          </View>
        </View>
      ) : (
        <View style={s.callout} wrap={false}>
          <Text style={s.calloutTitle}>Next step: the full {safe(audit.name)}</Text>
          <Text style={s.calloutText}>
            {safe(`This free scan asked ${scan.queries.length} questions. The audit ($${audit.priceUsd}, one-time) asks 30, breaks down every competitor, and gives you a prioritised fix list plus a 15-minute walkthrough video. velox.click/pricing`)}
          </Text>
        </View>
      )}
    </Shell>
  );
  return renderToBuffer(doc);
}
