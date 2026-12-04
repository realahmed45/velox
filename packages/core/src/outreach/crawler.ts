import dns from 'node:dns/promises';
import { LEAD_CONFIG } from '../config/index';
import { appUrl } from '../env';
import { normalizeDomain } from '../scanner/match';

export interface FoundEmail {
  address: string;
  source: 'website';
  verifiedMx: boolean;
}

const USER_AGENT = () => `VeloxBot/1.0 (+${appUrl()}/privacy)`;
const PATHS = ['/', '/contact', '/contact-us', '/about'];
const GENERIC_LOCALS = new Set(
  'info contact hello enquiries enquiry inquiries inquiry admin office reception support sales mail email bookings booking appointments team help hi general frontdesk care'.split(' '),
);
const FREE_MAIL = new Set(
  'gmail.com googlemail.com outlook.com hotmail.com hotmail.co.uk live.com live.co.uk yahoo.com yahoo.co.uk icloud.com me.com aol.com btinternet.com proton.me protonmail.com msn.com'.split(' '),
);
const BAD_LOCAL = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|abuse|webmaster|privacy|dpo|gdpr|unsubscribe|bounce|example|test|user|name|you|your|email|username|firstname)/i;
const BAD_DOMAIN = /(example\.(com|org|net)|domain\.com|email\.com|yourdomain|sentry\.io|wixpress\.com|sentry-next|godaddy\.com|schema\.org|w3\.org|googleapis\.com)$/i;
const FILE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|css|js|ico|woff2?|ttf|pdf|mp4)$/i;
const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;

/** Minimal robots.txt check for "User-agent: *" Disallow rules. */
function parseRobots(txt: string): (path: string) => boolean {
  const disallow: string[] = [];
  let applies = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim();
    const [k, ...rest] = line.split(':');
    const v = rest.join(':').trim();
    if (/^user-agent$/i.test(k)) applies = v === '*' || /veloxbot/i.test(v);
    else if (applies && /^disallow$/i.test(k) && v) disallow.push(v);
  }
  return (path) => !disallow.some((d) => path.startsWith(d.replace(/\*.*$/, '')));
}

async function fetchText(url: string, maxBytes = 1_000_000): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT(), Accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' },
    redirect: 'follow',
    signal: AbortSignal.timeout(LEAD_CONFIG.crawlTimeoutMs),
  });
  if (!res.ok) return '';
  const type = res.headers.get('content-type') ?? '';
  if (type && !/text|html|xml/i.test(type)) return '';
  return (await res.text()).slice(0, maxBytes);
}

function decode(html: string): string {
  return html
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&commat;/gi, '@')
    .replace(/&period;/gi, '.')
    .replace(/%40/gi, '@')
    .replace(/\s*[\[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[\[(]\s*dot\s*[\])]\s*/gi, '.');
}

export function extractEmails(html: string): string[] {
  const out = new Set<string>();
  for (const m of decode(html).matchAll(EMAIL_RE)) {
    const email = m[0].toLowerCase().replace(/\.+$/, '');
    if (FILE_EXT.test(email)) continue;
    const [local, domain] = email.split('@');
    if (!local || !domain || BAD_LOCAL.test(local) || BAD_DOMAIN.test(domain)) continue;
    if (/^[0-9a-f]{20,}$/.test(local)) continue; // tracking hashes
    out.add(email);
  }
  return [...out];
}

/** Lower = better (Section 8.2 preference order). Returns null when the address must be ignored. */
export function rankEmail(email: string, siteDomain: string): number | null {
  const [local, domain] = email.split('@');
  const onSite = domain === siteDomain || domain.endsWith(`.${siteDomain}`) || siteDomain.endsWith(`.${domain}`);
  if (onSite) return GENERIC_LOCALS.has(local) ? 1 : 0; // personal-looking first, then info@/contact@
  if (FREE_MAIL.has(domain)) return 2; // small businesses often publish a Gmail address
  return null; // unrelated domain (web-designer credit, widget vendor…)
}

const mxCache = new Map<string, boolean>();
export async function hasMx(domain: string): Promise<boolean> {
  if (mxCache.has(domain)) return mxCache.get(domain)!;
  let ok = false;
  try {
    ok = (await dns.resolveMx(domain)).some((r) => r.exchange && r.exchange !== '.');
  } catch {
    ok = false;
  }
  mxCache.set(domain, ok);
  return ok;
}

/**
 * Finds business contact emails published on the business's own website.
 * Crawls up to 4 pages, respects robots.txt, never guesses or generates addresses.
 */
export async function findEmails(website: string): Promise<FoundEmail[]> {
  const siteDomain = normalizeDomain(website);
  if (!siteDomain) return [];
  let origin: string;
  try {
    origin = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).origin;
  } catch {
    return [];
  }

  let allowed: (path: string) => boolean = () => true;
  try {
    const robots = await fetchText(`${origin}/robots.txt`, 100_000);
    if (robots && !/<html/i.test(robots)) allowed = parseRobots(robots);
  } catch {
    /* no robots.txt → allowed */
  }

  const found = new Set<string>();
  for (const path of PATHS.slice(0, LEAD_CONFIG.crawlMaxPages)) {
    if (!allowed(path)) continue;
    try {
      extractEmails(await fetchText(origin + path)).forEach((e) => found.add(e));
    } catch {
      /* page missing or slow: move on */
    }
  }

  const ranked = [...found]
    .map((address) => ({ address, rank: rankEmail(address, siteDomain) }))
    .filter((e): e is { address: string; rank: number } => e.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 5);

  const out: FoundEmail[] = [];
  for (const e of ranked) out.push({ address: e.address, source: 'website', verifiedMx: await hasMx(e.address.split('@')[1]) });
  // Deliverable addresses first, keeping preference order within each group.
  return out.sort((a, b) => Number(b.verifiedMx) - Number(a.verifiedMx));
}
