// Turns the free-text detection and price cells of data/agencies_tools.csv into values the code can match on.
// The CSV stays the source of truth: nothing here invents a signal or a price, it only reads what is written.
import type { HostSignature, PriceRange, ToolSignatures } from '../models/types';

const NOT_A_TLD = new Set(['js', 'css', 'html', 'htm', 'json', 'png', 'jpg', 'svg', 'php', 'txt', 'xml']);
const stripSources = (cell: string) => cell.replace(/\[src:[^\]]*\]/gi, ' ');
const isNone = (segment: string) => /^\s*(none|n\/a)\b/i.test(segment);
const segments = (cell: string | undefined) =>
  stripSources(cell ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s && !isNone(s));

/**
 * Host names written in a sentence. Placeholders and wildcards are dropped from the front:
 * "*.hs-scripts.com" → hs-scripts.com, "<HubID>.groupX.sites.hubspot.net" → sites.hubspot.net.
 * Tokens that are not real host names ("tf.createWidget", "help.<domain>", "widget.js") are ignored.
 */
export function hostsIn(text: string): Array<{ host: string; path?: string }> {
  const out: Array<{ host: string; path?: string }> = [];
  for (const rawToken of text.split(/[\s,()]+/)) {
    const token = rawToken.replace(/^['"`]+|['"`.:]+$/g, '');
    if (!token.includes('.')) continue;
    const slash = token.indexOf('/');
    const hostPart = slash === -1 ? token : token.slice(0, slash);
    const path = slash === -1 ? '' : token.slice(slash).replace(/<[^>]*>.*$/, '').replace(/\/+$/, '');
    const labels = hostPart.split('.');
    // Drop leading wildcard / placeholder labels.
    while (labels.length && !/^[a-z0-9-]+$/.test(labels[0])) labels.shift();
    if (labels.length < 2) continue;
    if (!labels.every((l) => /^[a-z0-9-]+$/.test(l))) continue;
    const tld = labels[labels.length - 1];
    if (!/^[a-z]{2,}$/.test(tld) || NOT_A_TLD.has(tld)) continue;
    const host = labels.join('.');
    if (!out.some((o) => o.host === host && (o.path ?? '') === path)) out.push(path ? { host, path } : { host });
  }
  return out;
}

function hostSignatures(cell: string | undefined): { hosts: HostSignature[]; urlContains: string[] } {
  const hosts: HostSignature[] = [];
  const urlContains: string[] = [];
  for (const seg of segments(cell)) {
    if (/^(js\b|cookies?\b|form#|html\.)/i.test(seg)) continue; // page internals we cannot see from outside
    const unverified = /unverified/i.test(seg);
    for (const h of hostsIn(seg)) {
      if (hosts.some((x) => x.host === h.host && x.path === h.path)) continue;
      hosts.push({ ...h, ...(unverified ? { unverified: true } : {}) });
    }
    const named = seg.match(/^([a-z0-9]+(?:-[a-z0-9]+){2,}) script\b/i);
    if (named) urlContains.push(named[1].toLowerCase());
  }
  return { hosts, urlContains };
}

function dnsSignatures(cell: string | undefined): Pick<ToolSignatures, 'txt' | 'spf' | 'mx'> {
  const txt: string[] = [];
  const spf: string[] = [];
  const mx: string[] = [];
  const add = (list: string[], v: string) => !list.includes(v) && list.push(v);
  for (const seg of segments(cell)) {
    if (/not tool-specific/i.test(seg)) continue; // e.g. google-site-verification: everybody has one
    const hosts = hostsIn(seg).map((h) => h.host);
    if (/^mx\b/i.test(seg)) {
      hosts.forEach((h) => add(mx, h));
      continue;
    }
    if (hosts.length) {
      hosts.forEach((h) => add(spf, h));
      continue;
    }
    const quoted = seg.match(/'([a-z0-9-]+)'/i);
    if (quoted) {
      add(txt, quoted[1].toLowerCase());
      continue;
    }
    for (const m of seg.matchAll(/\b[a-z0-9]+(?:-[a-z0-9]+)+=?/g)) add(txt, m[0].replace(/=$/, ''));
  }
  return { txt, spf, mx };
}

/** Words too common, or too vague, to count as a mention of a product. */
const VAGUE_KEYWORDS = /^(client reporting|proofing tool|forecast|atlassian)$/i;

export function parseSignatures(raw: Record<string, string>): ToolSignatures {
  const script = hostSignatures(raw.detection_script_hosts);
  const cname = hostSignatures(raw.detection_cname).hosts;
  const dns = dnsSignatures(raw.detection_dns_txt);
  const keywords = (raw.detection_job_keywords ?? '')
    .split(';')
    .map((k) => k.trim())
    .filter((k) => k && !VAGUE_KEYWORDS.test(k) && !isNone(k));
  return { scriptHosts: script.hosts, urlContains: script.urlContains, ...dns, cname, keywords };
}

/**
 * Price range from a cell such as "90 (annual) / 100 (monthly)" or "39 (Growth) / 59 (Premium), annual".
 * Only the first statement (before ";") is read, brackets and trailing notes are ignored, so
 * "800 (annual) / 890 (monthly), incl. 3 Core seats, 2,000 marketing contacts" gives 800–890, not 3 or 2,000.
 * base = the first figure (the CSV lists the typical plan first).
 */
export function parsePriceRange(cell: string | undefined): PriceRange | null {
  const first = (cell ?? '')
    .split(';')[0]
    .replace(/\([^)]*\)/g, ' ')
    .split(/,\s/)[0]
    .replace(/(\d),(?=\d{3}\b)/g, '$1'); // "1,090" → 1090
  const numbers = [...first.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])).filter((n) => n > 0);
  if (!numbers.length) return null;
  return { low: Math.min(...numbers), base: numbers[0], high: Math.max(...numbers) };
}

/** A per-seat cell that only prices "extra" or "additional" seats means the flat price is the real bill. */
export const seatPriceIsAddOn = (cell: string | undefined) => /\b(extra|additional)\b/i.test(cell ?? '');
