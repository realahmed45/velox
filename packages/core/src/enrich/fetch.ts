// Polite page fetching for website checks: clear user agent, robots.txt respected, 10 s timeout,
// size limit, and no requests to private network addresses.
import dns from 'node:dns/promises';
import net from 'node:net';

export const BOT_NAME = 'VELOXBot';
export const userAgent = () =>
  `Mozilla/5.0 (compatible; ${BOT_NAME}/1.0; +${(process.env.APP_URL || 'https://velox.click').replace(/\/$/, '')}/bot)`;

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1_500_000;
/** Tests run sample sites on localhost. Never set this in production. */
const allowLocal = () => process.env.ENRICH_ALLOW_LOCAL === '1';

function isPrivateIp(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
  }
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224
  );
}

/** Throws unless the URL is plain http(s) to a public host. Stops a listing from pointing us at internal systems. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('not a web address');
  if (allowLocal()) return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || addresses.some(isPrivateIp)) throw new Error('address is not public');
  return url;
}

export interface Page {
  url: string; // final URL after redirects
  status: number;
  html: string;
  ms: number;
}

/** GET with manual redirects, so every hop is checked. */
export async function fetchPage(raw: string): Promise<Page> {
  const started = Date.now();
  let current = raw;
  for (let hop = 0; hop < 6; hop++) {
    const url = await assertPublicUrl(current);
    const res = await fetch(url, {
      redirect: 'manual',
      headers: { 'User-Agent': userAgent(), Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, url).toString();
      await res.body?.cancel().catch(() => {});
      continue;
    }
    const type = res.headers.get('content-type') ?? '';
    if (res.ok && type && !/html|text|xml/i.test(type)) throw new Error('not an HTML page');
    // Read at most MAX_BYTES.
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    return { url: url.toString(), status: res.status, html: Buffer.concat(chunks).toString('utf8'), ms: Date.now() - started };
  }
  throw new Error('too many redirects');
}

/**
 * Reads robots.txt and says whether our bot may fetch `path`.
 * Follows the rules for "VELOXBot" when present, otherwise the rules for "*". No robots.txt means allowed.
 */
export async function robotsAllows(origin: string, path: string): Promise<boolean> {
  let text: string;
  try {
    const page = await fetchPage(`${origin}/robots.txt`);
    if (page.status !== 200) return true;
    text = page.html;
  } catch {
    return true;
  }
  return robotsTextAllows(text, path);
}

export function robotsTextAllows(text: string, path: string): boolean {
  const groups: Record<string, string[]> = {};
  let agents: string[] = [];
  let lastWasAgent = false;
  for (const line of text.split(/\r?\n/)) {
    const clean = line.split('#')[0].trim();
    const i = clean.indexOf(':');
    if (i < 0) continue;
    const field = clean.slice(0, i).trim().toLowerCase();
    const value = clean.slice(i + 1).trim();
    if (field === 'user-agent') {
      if (!lastWasAgent) agents = [];
      agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (field === 'disallow' || field === 'allow') {
        for (const a of agents) (groups[a] ??= []).push(`${field}:${value}`);
      }
    }
  }
  const rules = groups[BOT_NAME.toLowerCase()] ?? groups['*'] ?? [];
  // The longest matching rule wins; allow wins a tie.
  let best = { length: -1, allow: true };
  for (const rule of rules) {
    const [kind, ...rest] = rule.split(':');
    const pattern = rest.join(':');
    if (!pattern) continue;
    const prefix = pattern.replace(/\*.*$/, '').replace(/\$$/, '');
    if (path.startsWith(prefix) && (prefix.length > best.length || (prefix.length === best.length && kind === 'allow'))) {
      best = { length: prefix.length, allow: kind === 'allow' };
    }
  }
  return best.allow;
}
