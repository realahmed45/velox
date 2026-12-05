// Functions behind the public website: free scan, lead capture, unsubscribe.
import { FREE_SCAN_LIMITS } from './config/index';
import { makeReportToken, readReportToken, readUnsubscribeToken } from './crypto';
import { appUrl, env } from './env';
import { Business, getSettings, hitRateLimit, Lead, Prospect, Report, Scan, type BusinessDoc, type ScanDoc } from './models/index';
import { suppress } from './outreach/leads';
import { cancelPending } from './outreach/sender';
import { enqueue } from './queue';
import { engineRows, fixList, topSources } from './scanner/insights';
import { normalizeDomain, normalizeName } from './scanner/match';
import { createScan } from './scanner/run';

/** Cloudflare Turnstile server-side check. Skipped (allowed) only when no secret is configured (local dev). */
export async function verifyTurnstile(token: string | undefined, ip?: string): Promise<boolean> {
  const secret = env('TURNSTILE_SECRET_KEY');
  if (!secret) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
    return !!((await res.json()) as { success?: boolean })?.success;
  } catch {
    return false;
  }
}

export class RateLimitError extends Error {}

export interface FreeScanInput {
  businessName: string;
  city: string;
  niche: string;
  website?: string;
  ip: string;
}

/** Section 7.3 steps 1–2: rate limit, create / match the Business, create the Scan, queue the job. */
export async function startFreeScan(input: FreeScanInput): Promise<{ scanId: string }> {
  const settings = await getSettings();
  const perIp = settings.freeScanPerIpPerDay ?? FREE_SCAN_LIMITS.perIpPerDay;
  const sitewide = settings.freeScanSitewidePerHour ?? FREE_SCAN_LIMITS.sitewidePerHour;
  if (!(await hitRateLimit(`freescan:ip:${input.ip}`, perIp, 86_400))) {
    throw new RateLimitError(`You have used your ${perIp} free scans for today. Please come back tomorrow.`);
  }
  if (!(await hitRateLimit('freescan:site', sitewide, 3600))) {
    throw new RateLimitError('The scanner is very busy right now. Please try again in an hour.');
  }

  const name = input.businessName.trim();
  const city = input.city.trim();
  const niche = input.niche.trim().toLowerCase();
  const domain = normalizeDomain(input.website);
  const normalizedName = normalizeName(name);

  let business =
    (domain ? await Business.findOne({ domain }) : null) ??
    (await Business.findOne({ normalizedName, city: new RegExp(`^${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }));
  if (!business) {
    business = await Business.create({ name, normalizedName, domain, website: input.website?.trim() ?? '', city, niche });
  } else {
    if (!business.niche) business.niche = niche;
    if (!business.city) business.city = city;
    if (!business.domain && domain) {
      business.domain = domain;
      business.website = input.website?.trim() ?? '';
    }
    await business.save();
  }

  // The scan uses what the visitor typed (their niche wording), not what an older record says.
  const forScan = { ...(business.toObject() as BusinessDoc), niche, city };
  const scan = await createScan(forScan, 'free', { ip: input.ip });
  await enqueue('scan.run', { scanId: String(scan._id) });
  return { scanId: String(scan._id) };
}

/** What an anonymous visitor may see for a scan. Full detail only once `unlocked` (email captured). */
export function publicScanView(scan: ScanDoc, business: Pick<BusinessDoc, 'name' | 'city' | 'niche'> | null) {
  const done = scan.status === 'done';
  const ok = (scan.results ?? []).filter((r) => !r.error);
  const example = ok.find((r) => !r.targetMentioned && (r.recommended?.length ?? 0) > 0) ?? ok[0];
  const engines = [...new Set((scan.results ?? []).map((r) => r.engine))].map((engine) => {
    const rs = (scan.results ?? []).filter((r) => r.engine === engine);
    const good = rs.filter((r) => !r.error);
    return { engine, mentions: good.filter((r) => r.targetMentioned).length, total: good.length, failed: good.length === 0 };
  });
  return {
    id: String(scan._id),
    status: scan.status,
    type: scan.type,
    progress: scan.progress ?? { done: 0, total: 0, message: '' },
    error: scan.status === 'failed' ? 'The scan could not be completed. Please try again in a few minutes.' : null,
    business: business ? { name: business.name, city: business.city, niche: business.niche } : null,
    engineIds: scan.engines ?? [],
    queryCount: scan.queries?.length ?? 0,
    createdAt: scan.createdAt,
    unlocked: !!scan.unlocked,
    ...(done
      ? {
          score: scan.score ?? 0,
          mentions: scan.mentions ?? 0,
          total: scan.total ?? 0,
          competitors: (scan.competitors ?? []).slice(0, scan.unlocked ? 10 : 3).map((c) => ({ name: c.name, mentions: c.mentions })),
          example: example ? { engine: example.engine, query: example.query, answer: (example.answerText ?? '').slice(0, 600) } : null,
          engines,
          ...(scan.unlocked
            ? {
                queries: scan.queries,
                results: ok.map((r) => ({
                  engine: r.engine,
                  query: r.query,
                  targetMentioned: r.targetMentioned,
                  targetRank: r.targetRank,
                  recommended: (r.recommended ?? []).slice(0, 8).map((x) => x.name),
                })),
              }
            : {}),
        }
      : {}),
  };
}

/** Section 7.3 step 5: email gate → Lead + queued PDF report email. */
export async function captureLead(scanId: string, input: { name: string; email: string }): Promise<{ leadId: string }> {
  const scan = await Scan.findById(scanId);
  if (!scan || scan.type !== 'free') throw new Error('Scan not found');
  if (scan.status !== 'done') throw new Error('The scan has not finished yet');
  const email = input.email.toLowerCase().trim();
  let lead = await Lead.findOne({ scanId: scan._id, email });
  if (!lead) lead = await Lead.create({ businessId: scan.businessId, name: input.name.trim(), email, scanId: scan._id, source: 'free_scan' });
  scan.unlocked = true;
  await scan.save();
  if (!lead.reportSentAt) await enqueue('report.freeScan', { leadId: String(lead._id) }, { unique: true });
  return { leadId: String(lead._id) };
}

/** One-click unsubscribe: honoured immediately and permanently. Returns false for an invalid token. */
export async function unsubscribeByToken(token: string): Promise<boolean> {
  const prospectId = readUnsubscribeToken(token);
  if (!prospectId) return false;
  const prospect = await Prospect.findById(prospectId);
  if (!prospect) return true; // already gone: nothing left to email
  if (prospect.email) await suppress(prospect.email, 'unsubscribe');
  const business = await Business.findById(prospect.businessId).lean();
  for (const e of business?.emails ?? []) await suppress(e.address, 'unsubscribe');
  await cancelPending(prospect._id, 'unsubscribed');
  if (prospect.status !== 'converted') {
    prospect.status = 'unsubscribed';
    await prospect.save();
  }
  return true;
}

// ── Personal report page (sent to a prospect who replied "yes", or to anyone by hand) ──────────────

/** The private link to a finished scan's report page. Signed, so only links we hand out work. */
export const reportUrl = (scanId: string) => `${appUrl()}/report/${makeReportToken(scanId)}`;

/** Everything the personal report page shows. Null for a bad token or an unfinished scan. */
export async function reportView(token: string) {
  const scanId = readReportToken(token);
  if (!scanId) return null;
  const scan = (await Scan.findById(scanId).lean()) as ScanDoc | null;
  if (!scan || scan.status !== 'done') return null;
  const business = (await Business.findById(scan.businessId).lean()) as BusinessDoc | null;
  if (!business) return null;
  const [prospect, pdf] = await Promise.all([
    Prospect.findOne({ scanId: scan._id }).select('email').lean(),
    Report.exists({ scanId: scan._id, kind: 'free_scan' }),
  ]);
  const ok = (scan.results ?? []).filter((r) => !r.error);
  const engines = engineRows(scan);
  const sources = topSources(scan, normalizeDomain(business.website || business.domain));
  const example = ok.find((r) => !r.targetMentioned && (r.recommended?.length ?? 0) > 0) ?? ok[0];
  return {
    scanId,
    business: { name: business.name, city: business.city, niche: business.niche },
    email: prospect?.email || '',
    createdAt: scan.createdAt,
    score: scan.score ?? 0,
    mentions: scan.mentions ?? 0,
    total: scan.total ?? 0,
    queryCount: scan.queries?.length ?? 0,
    engines,
    competitors: (scan.competitors ?? []).slice(0, 10).map((c) => ({ name: c.name, mentions: c.mentions })),
    results: ok.map((r) => ({
      engine: r.engine,
      query: r.query,
      targetMentioned: r.targetMentioned,
      targetRank: r.targetRank ?? null,
      recommended: (r.recommended ?? []).slice(0, 8).map((x) => x.name),
    })),
    example: example ? { engine: example.engine, query: example.query, answer: (example.answerText ?? '').replace(/[*#_`]/g, '').slice(0, 700) } : null,
    sources: sources.slice(0, 6),
    fixes: fixList(scan, business, engines, sources).slice(0, 3),
    hasPdf: !!pdf,
  };
}

/** The reply text offered in the admin inbox when a prospect asks for their report. Editable before sending. */
export function reportReplyDraft(input: { businessName: string; scanId: string; queryCount: number; engineCount: number }): string {
  return `Hi,

Thanks for getting back to me. Here is the report for ${input.businessName}:

${reportUrl(input.scanId)}

It shows the questions we asked, which AI tools mentioned you, who they recommended instead, and the first things to fix. This was a quick check (${input.queryCount} ${input.queryCount === 1 ? 'question' : 'questions'} on ${input.engineCount} AI tools), so treat it as a first look.

Any questions, just reply here.

Ahmed
VELOX`;
}

/** Queue the PDF copy of a report page (made once per scan). */
export async function ensureReportPdf(scanId: string): Promise<void> {
  if (await Report.exists({ scanId, kind: 'free_scan' })) return;
  await enqueue('report.prospect', { scanId }, { unique: true });
}
