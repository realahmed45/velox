/** @jsxRuntime automatic @jsxImportSource react */
import { renderToBuffer, Text, View } from '@react-pdf/renderer';
import { ENGINE_LABELS } from '@velox/core/config';
import { PLANS } from '@velox/core/config/pricing';
import type { BusinessDoc, ScanDoc } from '@velox/core/models/types';
import { engineRows, fixList, topSources } from '@velox/core/scanner/insights';
import { normalizeDomain } from '@velox/core/scanner/match';
import { C, fmtDate, s, safe, Shell, Stat, Table } from './theme';

const label = (engine: string) => (ENGINE_LABELS as Record<string, string>)[engine] ?? engine;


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
