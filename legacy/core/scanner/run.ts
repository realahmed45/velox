import { ALL_ENGINES, ENGINE_LABELS, OUTREACH_ENGINES, SCAN_CONFIG, type EngineId } from '../config/index';
import { AnswerCache, Business, Scan, type BusinessDoc, type ScanDoc } from '../models/index';
import { getEngine } from './engines';
import { extractRecommended } from './extract';
import { createLimiter, errorMessage, withRetry } from './http';
import { isSameBusiness, matchTarget, normalizeName, type RecommendedItem, type TargetIdentity } from './match';
import { buildQueries } from './queries';
import { addSpend } from './spend';

/** One engine's answer to one query, before it is matched against any particular business. */
export interface BaseResult {
  engine: string;
  query: string;
  answerText: string;
  citations: string[];
  recommended: RecommendedItem[];
  error?: string;
  source: 'api' | 'cache' | 'manual';
  costUsd: number;
}

const limiters = new Map<string, ReturnType<typeof createLimiter>>();
const limiterFor = (engine: string) => {
  if (!limiters.has(engine)) limiters.set(engine, createLimiter(SCAN_CONFIG.concurrencyPerEngine));
  return limiters.get(engine)!;
};

const queryKey = (q: string) => q.toLowerCase().replace(/\s+/g, ' ').trim();

/** Asks one engine one question, reusing any identical answer from the last 24h (Section 6.6). */
export async function askCached(engineId: EngineId, query: string): Promise<BaseResult> {
  const key = queryKey(query);
  const since = new Date(Date.now() - SCAN_CONFIG.cacheTtlHours * 3600_000);
  const cached = await AnswerCache.findOne({ engine: engineId, queryKey: key, createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .lean();
  if (cached) {
    return {
      engine: engineId,
      query,
      answerText: cached.answerText ?? '',
      citations: cached.citations ?? [],
      recommended: (cached.recommended ?? []) as RecommendedItem[],
      source: 'cache',
      costUsd: 0,
    };
  }
  const engine = getEngine(engineId);
  try {
    if (!engine.configured()) throw new Error(`${engine.label} is not configured (missing API key or model)`);
    const answer = await limiterFor(engineId)(() => withRetry(() => engine.ask(query), SCAN_CONFIG.retries));
    let recommended: RecommendedItem[] = [];
    let extractCost = 0;
    try {
      const ex = await extractRecommended(answer.answerText, answer.citations);
      recommended = ex.recommended;
      extractCost = ex.costUsd;
    } catch (err) {
      // Keep the answer but surface the extraction failure; do not cache a half-processed answer.
      await addSpend('scan', answer.costUsd, 1);
      return { engine: engineId, query, answerText: answer.answerText, citations: answer.citations, recommended: [], error: `Extraction failed: ${errorMessage(err)}`, source: 'api', costUsd: answer.costUsd };
    }
    const costUsd = answer.costUsd + extractCost;
    await Promise.all([
      addSpend('scan', costUsd, 1),
      AnswerCache.create({ engine: engineId, queryKey: key, answerText: answer.answerText, citations: answer.citations, recommended }),
    ]);
    return { engine: engineId, query, answerText: answer.answerText, citations: answer.citations, recommended, source: 'api', costUsd };
  } catch (err) {
    return { engine: engineId, query, answerText: '', citations: [], recommended: [], error: errorMessage(err), source: 'api', costUsd: 0 };
  }
}

/** Runs every (query, engine) pair. One failing engine never fails the scan. */
export async function collectAnswers(
  queries: string[],
  engines: EngineId[],
  onProgress?: (done: number, total: number, message: string) => void | Promise<void>,
): Promise<BaseResult[]> {
  const pairs = queries.flatMap((query) => engines.map((engine) => ({ query, engine })));
  let done = 0;
  return Promise.all(
    pairs.map(async ({ query, engine }) => {
      const res = await askCached(engine, query);
      done++;
      await onProgress?.(done, pairs.length, `Asked ${ENGINE_LABELS[engine]}`);
      return res;
    }),
  );
}

export interface Evaluation {
  results: Array<BaseResult & { targetMentioned: boolean; targetRank: number | null }>;
  score: number;
  mentions: number;
  total: number;
  avgRank: number | null;
  competitors: Array<{ name: string; domain: string | null; mentions: number }>;
}

/** Sections 6.4 + 6.5: match one business against a set of answers and compute its score. */
export function evaluate(target: TargetIdentity, base: BaseResult[]): Evaluation {
  const results = base.map((r) => ({ ...r, ...(r.error ? { targetMentioned: false, targetRank: null } : matchTarget(target, r.recommended, r.citations)) }));
  // Only successful results count towards the score (Section 6.5).
  const ok = results.filter((r) => !r.error);
  const hits = ok.filter((r) => r.targetMentioned);
  const ranks = hits.map((r) => r.targetRank).filter((x): x is number => typeof x === 'number' && x > 0);

  const comp = new Map<string, { names: Map<string, number>; domain: string | null; mentions: number }>();
  for (const r of ok) {
    const seenInAnswer = new Set<string>();
    for (const item of r.recommended) {
      if (isSameBusiness(target, item)) continue;
      const key = normalizeName(item.name);
      if (!key || seenInAnswer.has(key)) continue;
      seenInAnswer.add(key);
      const entry = comp.get(key) ?? { names: new Map(), domain: null, mentions: 0 };
      entry.mentions++;
      entry.names.set(item.name, (entry.names.get(item.name) ?? 0) + 1);
      entry.domain ??= item.domain ?? null;
      comp.set(key, entry);
    }
  }
  const competitors = [...comp.values()]
    .map((e) => ({ name: [...e.names.entries()].sort((a, b) => b[1] - a[1])[0][0], domain: e.domain, mentions: e.mentions }))
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 10);

  return {
    results,
    score: ok.length ? Math.round((100 * hits.length) / ok.length) : 0,
    mentions: hits.length,
    total: ok.length,
    avgRank: ranks.length ? Math.round((ranks.reduce((a, b) => a + b, 0) / ranks.length) * 10) / 10 : null,
    competitors,
  };
}

export const targetOf = (b: Pick<BusinessDoc, 'name' | 'domain' | 'city'>): TargetIdentity => ({ name: b.name, domain: b.domain, city: b.city });

export async function queriesForScan(
  type: ScanDoc['type'],
  niche: string,
  city: string,
  own: string[] = [],
): Promise<{ queries: string[]; engines: EngineId[] }> {
  if (type === 'free') return { queries: await buildQueries(niche, city, SCAN_CONFIG.freeScanQueries), engines: ALL_ENGINES };
  if (type === 'outreach') return { queries: await buildQueries(niche, city, SCAN_CONFIG.outreachQueries), engines: OUTREACH_ENGINES };
  return { queries: await buildQueries(niche, city, SCAN_CONFIG.auditMaxQueries, own), engines: ALL_ENGINES };
}

/** Creates a queued Scan for a business. The caller enqueues the `scan.run` job. */
export async function createScan(
  business: BusinessDoc,
  type: ScanDoc['type'],
  opts: { ownQueries?: string[]; ip?: string } = {},
): Promise<ScanDoc> {
  if (!business.niche || !business.city) throw new Error('Business needs a niche and a city before it can be scanned');
  const { queries, engines } = await queriesForScan(type, business.niche, business.city, opts.ownQueries);
  const scan = await Scan.create({
    businessId: business._id,
    type,
    queries,
    engines,
    status: 'queued',
    ip: opts.ip,
    progress: { done: 0, total: queries.length * engines.length, message: 'Queued' },
  });
  return scan.toObject() as ScanDoc;
}

/** Runs a queued scan end to end (job: scan.run). */
export async function runScan(scanId: string): Promise<ScanDoc> {
  const scan = await Scan.findById(scanId);
  if (!scan) throw new Error(`Scan ${scanId} not found`);
  const business = await Business.findById(scan.businessId).lean();
  if (!business) throw new Error('Business not found for scan');
  const previousScore = business.latestScore ?? null;

  scan.status = 'running';
  await scan.save();
  try {
    let lastWrite = 0;
    const base = await collectAnswers(scan.queries, scan.engines as EngineId[], async (done, total, message) => {
      if (Date.now() - lastWrite < 800 && done < total) return;
      lastWrite = Date.now();
      await Scan.updateOne({ _id: scan._id }, { $set: { progress: { done, total, message } } });
    });
    // Keep manual Copilot / Meta AI spot-checks that were added before a re-run.
    const manual = (scan.toObject().results ?? []).filter((r) => r.source === 'manual') as unknown as BaseResult[];
    const ev = evaluate(targetOf(business as BusinessDoc), [...base, ...manual]);
    if (ev.total === 0) throw new Error(`Every AI engine failed. First error: ${base.find((b) => b.error)?.error ?? 'unknown'}`);

    scan.set({
      results: ev.results,
      score: ev.score,
      mentions: ev.mentions,
      total: ev.total,
      avgRank: ev.avgRank,
      competitors: ev.competitors,
      costUsd: base.reduce((s, r) => s + r.costUsd, 0),
      status: 'done',
      progress: { done: base.length, total: base.length, message: 'Done' },
    });
    await scan.save();
    await Business.updateOne({ _id: business._id }, { $set: { latestScore: ev.score, latestScanId: scan._id } });
    const out = scan.toObject() as ScanDoc & { previousScore?: number | null };
    out.previousScore = previousScore;
    return out;
  } catch (err) {
    await Scan.updateOne({ _id: scan._id }, { $set: { status: 'failed', error: errorMessage(err) } });
    throw err;
  }
}

/** Admin "Manual check": store a pasted Copilot / Meta AI answer as a normal result and re-score. */
export async function addManualResult(scanId: string, engine: 'copilot' | 'meta_ai', query: string, answerText: string): Promise<ScanDoc> {
  const scan = await Scan.findById(scanId);
  if (!scan) throw new Error('Scan not found');
  const business = await Business.findById(scan.businessId).lean();
  if (!business) throw new Error('Business not found');
  const citations = [...answerText.matchAll(/https?:\/\/[^\s)\]>"']+/g)].map((m) => m[0]);
  const { recommended, costUsd } = await extractRecommended(answerText, citations);
  await addSpend('scan', costUsd, 0);

  const existing = (scan.toObject().results ?? []).filter((r) => !(r.engine === engine && r.query === query)) as unknown as BaseResult[];
  const ev = evaluate(targetOf(business as BusinessDoc), [...existing, { engine, query, answerText, citations, recommended, source: 'manual', costUsd }]);
  scan.set({ results: ev.results, score: ev.score, mentions: ev.mentions, total: ev.total, avgRank: ev.avgRank, competitors: ev.competitors });
  if (!scan.engines.includes(engine)) scan.engines.push(engine);
  if (scan.status !== 'running') scan.status = 'done';
  await scan.save();
  if (String(business.latestScanId) === String(scan._id) || !business.latestScanId) {
    await Business.updateOne({ _id: business._id }, { $set: { latestScore: ev.score, latestScanId: scan._id } });
  }
  return scan.toObject() as ScanDoc;
}
