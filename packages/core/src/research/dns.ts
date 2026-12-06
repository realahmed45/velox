// Public DNS lookups for one domain, with Node's built-in resolver. No third-party API.
import { Resolver } from 'node:dns/promises';
import { randomBytes } from 'node:crypto';
import { RESEARCH } from '../config/index';
import type { DnsFacts } from './detect';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** "Nothing there" answers are normal; anything else (timeouts, refused) is recorded as an error. */
const EMPTY = new Set(['ENODATA', 'ENOTFOUND', 'ENONAME', 'NXDOMAIN']);

export async function collectDns(domain: string, opts: { gapMs?: number; onStep?: (label: string) => void } = {}): Promise<DnsFacts> {
  const gap = opts.gapMs ?? RESEARCH.dnsGapMs;
  const resolver = new Resolver({ timeout: 4000, tries: 2 });
  const facts: DnsFacts = { txt: [], mx: [], dkim: [], wildcard: false, subdomains: [], errors: [] };
  let first = true;

  async function ask<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
    if (!first) await sleep(gap);
    first = false;
    opts.onStep?.(label);
    try {
      return await fn();
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (!EMPTY.has(code)) facts.errors.push(`${label}: ${code || (err as Error).message}`);
      return null;
    }
  }
  const lower = (h: string) => h.toLowerCase().replace(/\.$/, '');

  const txt = await ask('TXT records', () => resolver.resolveTxt(domain));
  facts.txt = (txt ?? []).map((chunks) => chunks.join(''));

  const mx = await ask('MX records', () => resolver.resolveMx(domain));
  facts.mx = (mx ?? []).sort((a, b) => a.priority - b.priority).map((m) => lower(m.exchange));

  for (const selector of RESEARCH.dkimSelectors) {
    const name = `${selector}._domainkey.${domain}`;
    const cname = await ask(`DKIM ${selector}`, () => resolver.resolveCname(name));
    if (cname?.length) {
      facts.dkim.push({ selector, target: lower(cname[0]) });
    } else if (selector === 'google') {
      // Google Workspace publishes its key as a plain TXT record.
      const key = await ask('DKIM google (TXT)', () => resolver.resolveTxt(name));
      if (key?.length) facts.dkim.push({ selector, target: 'txt' });
    }
  }

  // A made-up subdomain that resolves means a wildcard record: subdomain results would be meaningless.
  const random = `x${randomBytes(4).toString('hex')}.${domain}`;
  const wild = (await ask('wildcard check', () => resolver.resolveCname(random))) ?? (await ask('wildcard check (A)', () => resolver.resolve4(random)));
  facts.wildcard = !!wild?.length;
  if (!facts.wildcard) {
    for (const label of RESEARCH.subdomains) {
      const name = `${label}.${domain}`;
      const cname = await ask(`subdomain ${label}`, () => resolver.resolveCname(name));
      if (cname?.length) facts.subdomains.push({ name, target: lower(cname[0]) });
    }
  }
  return facts;
}
