// Matches what we observed about an agency (DNS records, hosts its website loads, careers text) against the
// detection signals from the price file. Pure functions: no network, no database, easy to test.
import type { Confidence, Evidence, ToolSignatures } from '../models/types';

/** A tool we can recognise: a row of the price file, or one of the extra tools below. */
export interface KnownTool {
  key: string;
  name: string;
  category: string;
  signatures: ToolSignatures;
  /** False for tools that have no row in the price file (detected, but never costed). */
  priced: boolean;
}

const sig = (s: Partial<ToolSignatures>): ToolSignatures => ({ scriptHosts: [], urlContains: [], txt: [], spf: [], mx: [], cname: [], keywords: [], ...s });
const hosts = (...list: string[]) => list.map((host) => ({ host }));

/**
 * Tools the briefing names that have no row in agencies_tools.csv yet, so they have no price here.
 * They are still worth recording: some belong to the Phase 1 offer (Freshdesk, Help Scout, Toggl, Clockify,
 * NordPass, 1Password), and Zoho / Microsoft 365 tell us what kind of stack the agency runs.
 * Signals are from the briefing and the vendors' public set-up guides.
 */
export const EXTRA_TOOLS: KnownTool[] = [
  { key: 'zoho', name: 'Zoho', category: 'Office suite (Zoho)', priced: false, signatures: sig({ txt: ['zoho-verification'], spf: ['zoho.com', 'zoho.eu', 'zcsend.net'], mx: ['zoho.com', 'zoho.eu'] }) },
  { key: 'microsoft-365', name: 'Microsoft 365', category: 'Email / office suite', priced: false, signatures: sig({ spf: ['spf.protection.outlook.com'], mx: ['mail.protection.outlook.com'], cname: hosts('onmicrosoft.com') }) },
  { key: 'nordpass', name: 'NordPass', category: 'Password manager', priced: false, signatures: sig({ txt: ['nordpass-domain-verification'], keywords: ['NordPass'] }) },
  { key: '1password', name: '1Password', category: 'Password manager', priced: false, signatures: sig({ txt: ['1password-site-verification'], keywords: ['1Password'] }) },
  { key: 'freshdesk', name: 'Freshdesk', category: 'Helpdesk', priced: false, signatures: sig({ spf: ['email.freshdesk.com'], cname: hosts('freshdesk.com'), keywords: ['Freshdesk'] }) },
  { key: 'help-scout', name: 'Help Scout', category: 'Helpdesk', priced: false, signatures: sig({ scriptHosts: hosts('beacon-v2.helpscout.net'), spf: ['helpscoutemail.com'], cname: hosts('helpscoutdocs.com'), keywords: ['Help Scout'] }) },
  { key: 'toggl', name: 'Toggl Track', category: 'Time tracking', priced: false, signatures: sig({ keywords: ['Toggl'] }) },
  { key: 'clockify', name: 'Clockify', category: 'Time tracking', priced: false, signatures: sig({ keywords: ['Clockify'] }) },
  { key: 'mailgun', name: 'Mailgun', category: 'Email sending', priced: false, signatures: sig({ spf: ['mailgun.org'] }) },
  { key: 'sendgrid', name: 'SendGrid', category: 'Email sending', priced: false, signatures: sig({ spf: ['sendgrid.net'], cname: hosts('sendgrid.net') }) },
];

/** Extra DNS signals (from the briefing) for tools that do have a row in the price file. */
const EXTRA_SIGNALS: Array<{ match: RegExp; add: Partial<ToolSignatures> }> = [
  { match: /^google workspace/i, add: { spf: ['_spf.google.com'], mx: ['google.com'] } },
  { match: /^mailchimp/i, add: { spf: ['servers.mcsv.net'], cname: hosts('mcsv.net', 'mandrillapp.com') } },
  { match: /^zendesk/i, add: { cname: hosts('zendesk.com') } },
  { match: /^intercom/i, add: { cname: hosts('intercom.io', 'intercom-mail.com') } },
];

/** Adds the extra signals to the tools from the price file and appends the extra tools. */
export function knownTools(tools: Array<{ key: string; name: string; category: string; signatures?: ToolSignatures }>): KnownTool[] {
  const priced = tools.map((t) => {
    const s = sig(t.signatures ?? {});
    for (const extra of EXTRA_SIGNALS.filter((e) => e.match.test(t.name))) {
      for (const [k, v] of Object.entries(extra.add) as Array<[keyof ToolSignatures, any[]]>) {
        for (const item of v) {
          const list = s[k] as any[];
          const same = (a: any, b: any) => (typeof a === 'string' ? a === b : a.host === b.host);
          if (!list.some((x) => same(x, item))) list.push(item);
        }
      }
    }
    return { key: t.key, name: t.name, category: t.category, signatures: s, priced: true };
  });
  const taken = new Set(priced.map((p) => p.key));
  return [...priced, ...EXTRA_TOOLS.filter((e) => !taken.has(e.key))];
}

// ── What we observed ────────────────────────────────────────────────────────
export interface DnsFacts {
  txt: string[];
  mx: string[];
  /** DKIM selector → what the record points at (CNAME target, or "txt" when it is a plain key). */
  dkim: Array<{ selector: string; target: string }>;
  wildcard: boolean;
  subdomains: Array<{ name: string; target: string }>;
  errors: string[];
}
export interface WebFacts {
  /** Every third-party URL the pages requested (scripts, frames, images, API calls). */
  requests: Array<{ url: string; page: string }>;
  iframes: Array<{ url: string; page: string }>;
  links: Array<{ url: string; page: string }>;
  /** Text of the careers page and job posts. */
  careersText: Array<{ text: string; page: string }>;
}

export interface Hit {
  toolKey: string;
  toolName: string;
  category: string;
  priced: boolean;
  confidence: Confidence;
  evidence: Evidence[];
}

const hostMatches = (host: string, pattern: string) => host === pattern || host.endsWith(`.${pattern}`);
function urlParts(url: string): { host: string; path: string } | null {
  try {
    const u = new URL(url);
    return { host: u.hostname.toLowerCase().replace(/^www\./, ''), path: u.pathname };
  } catch {
    return null;
  }
}

/** Brand names that are also ordinary words. They only count next to another tool name or a "tools we use" phrase. */
const AMBIGUOUS = /^(float|harvest|slack|notion|loom|make|basecamp|intercom|forecast)$/i;
const TOOL_CONTEXT = /\b(experience|experienced|proficien\w+|familiar\w*|knowledge|tools?|software|platforms?|systems?|using|use of|such as|e\.g\.|including|stack)\b/i;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds a keyword in text and returns the sentence around it, or null. */
export function findKeyword(text: string, keyword: string, otherKeywords: string[] = []): string | null {
  const ambiguous = AMBIGUOUS.test(keyword);
  const re = new RegExp(`(?<![A-Za-z0-9])${escapeRe(keyword)}(?![A-Za-z0-9])`, ambiguous ? 'g' : 'gi');
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    const around = text.slice(Math.max(0, at - 120), at + keyword.length + 120);
    if (ambiguous) {
      const near = around.replace(m[0], ' ');
      const otherTool = otherKeywords.some((k) => k.toLowerCase() !== keyword.toLowerCase() && new RegExp(`(?<![A-Za-z0-9])${escapeRe(k)}(?![A-Za-z0-9])`).test(near));
      if (!otherTool && !TOOL_CONTEXT.test(text.slice(Math.max(0, at - 80), at))) continue;
    }
    return around.replace(/\s+/g, ' ').trim();
  }
  return null;
}

const RANK: Record<Confidence, number> = { confirmed: 2, likely: 1, assumed: 0 };

/** All tools recognised from the facts, each with its evidence. */
export function detectTools(tools: KnownTool[], dns: DnsFacts | null, web: WebFacts | null): Hit[] {
  const found = new Map<string, { tool: KnownTool; confidence: Confidence; evidence: Evidence[] }>();
  const add = (tool: KnownTool, confidence: Confidence, ev: Evidence) => {
    const hit = found.get(tool.key) ?? { tool, confidence, evidence: [] };
    if (RANK[confidence] > RANK[hit.confidence]) hit.confidence = confidence;
    if (!hit.evidence.some((e) => e.type === ev.type && e.detail === ev.detail) && hit.evidence.length < 8) hit.evidence.push(ev);
    found.set(tool.key, hit);
  };

  if (dns) {
    const spfRecords = dns.txt.filter((t) => /^v=spf1\b/i.test(t));
    for (const tool of tools) {
      const s = tool.signatures;
      for (const token of s.txt) {
        const rec = dns.txt.find((t) => t.toLowerCase().startsWith(token.toLowerCase()));
        if (rec) add(tool, 'confirmed', { type: 'dns_txt', detail: `TXT record "${rec.slice(0, 60)}${rec.length > 60 ? '…' : ''}"` });
      }
      for (const host of s.spf) {
        const rec = spfRecords.find((r) => r.toLowerCase().includes(host.toLowerCase()));
        if (rec) add(tool, 'confirmed', { type: 'spf', detail: `SPF record includes ${host}` });
      }
      for (const host of s.mx) {
        const mx = dns.mx.find((m) => hostMatches(m, host));
        if (mx) add(tool, 'confirmed', { type: 'mx', detail: `Mail is handled by ${mx}` });
      }
      for (const c of s.cname) {
        for (const sub of dns.wildcard ? [] : dns.subdomains) {
          if (hostMatches(sub.target, c.host)) add(tool, c.unverified ? 'likely' : 'confirmed', { type: 'subdomain', detail: `${sub.name} points to ${sub.target}` });
        }
        for (const d of dns.dkim) {
          if (hostMatches(d.target, c.host)) add(tool, c.unverified ? 'likely' : 'confirmed', { type: 'dkim', detail: `DKIM key ${d.selector}._domainkey points to ${d.target}` });
        }
      }
      if (/^google workspace/i.test(tool.name) && dns.dkim.some((d) => d.selector === 'google')) {
        add(tool, 'confirmed', { type: 'dkim', detail: 'DKIM key google._domainkey is published' });
      }
    }
  }

  if (web) {
    const allKeywords = tools.flatMap((t) => t.signatures.keywords);
    for (const tool of tools) {
      const s = tool.signatures;
      const matchUrl = (url: string) => {
        const parts = urlParts(url);
        if (!parts) return null;
        return s.scriptHosts.find((h) => hostMatches(parts.host, h.host.replace(/^www\./, '')) && (!h.path || parts.path.startsWith(h.path))) ?? null;
      };
      for (const r of web.requests) {
        const h = matchUrl(r.url);
        if (h) add(tool, h.unverified ? 'likely' : 'confirmed', { type: 'script', detail: `The website loads ${urlParts(r.url)?.host}`, url: r.page });
        else if (s.urlContains.some((u) => r.url.toLowerCase().includes(u))) add(tool, 'confirmed', { type: 'script', detail: `The website loads a ${tool.name} script`, url: r.page });
      }
      for (const f of web.iframes) {
        const h = matchUrl(f.url);
        if (h) add(tool, h.unverified ? 'likely' : 'confirmed', { type: 'iframe', detail: `The website embeds ${urlParts(f.url)?.host}`, url: f.page });
      }
      for (const l of web.links) {
        const h = matchUrl(l.url);
        if (h) add(tool, 'likely', { type: 'link', detail: `The website links to ${urlParts(l.url)?.host}`, url: l.page });
      }
      for (const c of web.careersText) {
        for (const k of s.keywords) {
          const quote = findKeyword(c.text, k, allKeywords);
          if (quote) {
            add(tool, 'likely', { type: 'careers', detail: `Careers page mentions "${k}": “…${quote}…”`, url: c.page });
            break;
          }
        }
      }
    }
  }

  // One signal that fits several products of the same vendor (HubSpot Sales and Marketing, Jira and Confluence)
  // cannot tell us which product or plan they pay for, so none of them may be "confirmed" on that signal alone.
  const hits = [...found.values()];
  const owners = new Map<string, Set<string>>();
  for (const h of hits) for (const e of h.evidence) owners.set(`${e.type}|${e.detail}`, (owners.get(`${e.type}|${e.detail}`) ?? new Set()).add(h.tool.key));
  for (const h of hits) {
    const own = h.evidence.filter((e) => owners.get(`${e.type}|${e.detail}`)!.size === 1 && e.type !== 'careers' && e.type !== 'link');
    if (h.confidence === 'confirmed' && own.length === 0) h.confidence = 'likely';
  }

  return hits
    .map((h) => ({ toolKey: h.tool.key, toolName: h.tool.name, category: h.tool.category, priced: h.tool.priced, confidence: h.confidence, evidence: h.evidence }))
    .sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || a.toolName.localeCompare(b.toolName));
}
