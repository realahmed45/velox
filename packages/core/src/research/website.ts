// Loads a few public pages of an agency's website (home, team, about, careers, up to three job posts, contact)
// and records what a visitor's browser would see: the third-party hosts the pages load, the links, the text.
// Uses headless Chromium (Playwright). If the browser cannot start, falls back to plain HTTP + reading the HTML.
import { RESEARCH } from '../config/index';
import { normalizeDomain } from '../domain';
import { env } from '../env';
import { extractEmails, parseRobots } from '../outreach/crawler';

export type PageKind = 'home' | 'team' | 'about' | 'careers' | 'job' | 'contact';
export interface PersonListed {
  name: string;
  role: string;
}
export interface PageCapture {
  url: string;
  kind: PageKind;
  status: number;
  text: string;
  requests: string[];
  iframes: string[];
  links: Array<{ url: string; text: string }>;
  emails: string[];
  /** People listed on the page as repeated "photo + name + role" cards. */
  people: PersonListed[];
}
export interface SiteCapture {
  engine: 'playwright' | 'fetch';
  origin: string;
  pages: PageCapture[];
  /** Careers pages hosted elsewhere (Workable, Teamtailor …): noted, not loaded. */
  externalCareers: string[];
  openRoles: number;
  errors: string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A firm time limit. A crashed browser tab can leave a call waiting for ever; this never does. */
export function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${label} took longer than ${Math.round(ms / 1000)} seconds`)), ms)));
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}
const MAX_TEXT = 40_000;

const LINK_KINDS: Array<[PageKind, RegExp]> = [
  ['careers', /(career|jobs?\b|join[-_ ]?(us|the[-_ ]team|our[-_ ]team)|vacanc|work[-_ ](with|for)[-_ ]us|hiring|opportunit)/i],
  ['team', /(\bteam\b|our[-_ ]people|\bpeople\b|who[-_ ]we[-_ ]are|meet[-_ ]|leadership)/i],
  ['about', /\babout/i],
  ['contact', /contact|get[-_ ]in[-_ ]touch/i],
];
const JOB_POST = /(job|role|vacanc|position|opening|career)s?\/[^/?#]{3,}/i;

function sameSite(url: string, domain: string): boolean {
  return normalizeDomain(url) === domain || normalizeDomain(url).endsWith(`.${domain}`);
}

/** Picks the pages worth loading from the links on the homepage. */
export function planPages(home: PageCapture, domain: string): { pages: Array<{ url: string; kind: PageKind }>; externalCareers: string[] } {
  const chosen = new Map<PageKind, string>();
  const externalCareers: string[] = [];
  for (const link of home.links) {
    let u: URL;
    try {
      u = new URL(link.url);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol)) continue;
    const label = `${u.pathname} ${link.text}`;
    const kind = LINK_KINDS.find(([, re]) => re.test(label))?.[0];
    if (!kind) continue;
    if (!sameSite(link.url, domain)) {
      if (kind === 'careers' && !externalCareers.includes(u.hostname)) externalCareers.push(u.hostname);
      continue;
    }
    if (u.pathname === '/' || /\.(pdf|jpg|png|zip)$/i.test(u.pathname)) continue;
    const clean = u.origin + u.pathname;
    const current = chosen.get(kind);
    // Prefer the shortest path: "/careers" over "/careers/senior-seo-manager".
    if (!current || clean.length < current.length) chosen.set(kind, clean);
  }
  const order: PageKind[] = ['team', 'about', 'careers', 'contact'];
  return { pages: order.filter((k) => chosen.has(k)).map((kind) => ({ kind, url: chosen.get(kind)! })), externalCareers };
}

/** Links on the careers page that look like individual job posts. */
export function jobPostLinks(careers: PageCapture, domain: string): string[] {
  const base = new URL(careers.url);
  const out: string[] = [];
  for (const link of careers.links) {
    try {
      const u = new URL(link.url);
      if (!sameSite(link.url, domain)) continue;
      const deeper = u.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/') && u.pathname.length > base.pathname.length + 3;
      if (!deeper && !JOB_POST.test(u.pathname)) continue;
      const clean = u.origin + u.pathname;
      if (clean !== base.origin + base.pathname && !out.includes(clean)) out.push(clean);
    } catch {
      /* not a URL */
    }
  }
  return out;
}

// ── Browser engine ──────────────────────────────────────────────────────────
let browserPromise: Promise<any> | null = null;
async function getBrowser(): Promise<any> {
  if (!browserPromise) {
    browserPromise = (async () => {
      // Keep the browser's temporary files off the system drive when a folder is configured.
      const tmp = env('VELOX_TMP_DIR');
      if (tmp) process.env.TEMP = process.env.TMP = process.env.TMPDIR = tmp;
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage', '--no-sandbox'] });
      // If the browser dies (out of memory, crash), start a new one for the next agency.
      browser.on('disconnected', () => (browserPromise = null));
      return browser;
    })();
    browserPromise.catch(() => (browserPromise = null));
  }
  return browserPromise;
}
export async function closeBrowser(): Promise<void> {
  const b = browserPromise;
  browserPromise = null;
  if (b) await b.then((x) => x.close()).catch(() => {});
}

/** Runs inside the page: finds the biggest group of sibling cards that each hold a picture and a person's name. */
const PEOPLE_SCRIPT = `(() => {
  const NAME = /^[A-Z][A-Za-z\\u00C0-\\u024F'’.-]+(?: (?:[A-Z][A-Za-z\\u00C0-\\u024F'’.-]+|de|van|von|del|da|bin|al)){1,3}$/;
  const groups = new Map();
  for (const el of document.querySelectorAll('li, article, figure, div, a')) {
    const parent = el.parentElement;
    if (!parent) continue;
    const text = (el.innerText || '').trim();
    if (text.length < 5 || text.length > 200) continue;
    if (!el.querySelector('img, picture, svg, [style*="background-image"]') && !/background-image/.test(el.getAttribute('style') || '')) continue;
    const lines = text.split('\\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    // First and last name on separate lines.
    if (lines.length > 1 && /^[A-Z][A-Za-z'’-]+$/.test(lines[0]) && /^[A-Z][A-Za-z'’-]+$/.test(lines[1])) lines.splice(0, 2, lines[0] + ' ' + lines[1]);
    if (!NAME.test(lines[0])) continue;
    if (!groups.has(parent)) groups.set(parent, new Map());
    const key = el.tagName + '|' + el.className;
    const g = groups.get(parent);
    if (!g.has(key)) g.set(key, []);
    g.get(key).push({ name: lines[0], role: (lines[1] || '').slice(0, 80) });
  }
  let best = [];
  for (const g of groups.values()) for (const list of g.values()) if (list.length > best.length) best = list;
  // Cards are often spread over several rows or columns: also try grouping by tag + class across the page.
  const flat = new Map();
  for (const g of groups.values()) for (const [key, list] of g) flat.set(key, (flat.get(key) || []).concat(list));
  for (const list of flat.values()) if (list.length > best.length) best = list;
  const seen = new Set();
  return best.filter((p) => !seen.has(p.name) && seen.add(p.name)).slice(0, 400);
})()`;

const PAGE_SCRIPT = `(() => ({
  text: (document.body ? document.body.innerText : '').slice(0, ${MAX_TEXT}),
  links: Array.from(document.querySelectorAll('a[href]')).slice(0, 600).map((a) => ({ url: a.href, text: (a.innerText || '').trim().slice(0, 60) })),
  iframes: Array.from(document.querySelectorAll('iframe[src]')).map((f) => f.src),
  html: document.documentElement.outerHTML.slice(0, 600000),
}))()`;

async function loadWithBrowser(context: any, url: string, kind: PageKind, domain: string): Promise<PageCapture> {
  const page = await context.newPage();
  const requests = new Set<string>();
  page.on('request', (req: any) => {
    const u = req.url();
    if (/^https?:/.test(u) && !sameSite(u, domain) && requests.size < 400) requests.add(u.split('?')[0].slice(0, 200));
  });
  // Pictures, fonts and video are not needed and only cost the agency bandwidth.
  await page.route('**/*', (route: any) => (['image', 'media', 'font'].includes(route.request().resourceType()) ? route.abort() : route.continue()));
  try {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: RESEARCH.pageTimeoutMs });
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(RESEARCH.settleMs);
    const data = (await page.evaluate(PAGE_SCRIPT)) as { text: string; links: Array<{ url: string; text: string }>; iframes: string[]; html: string };
    const people = kind === 'team' || kind === 'about' ? ((await page.evaluate(PEOPLE_SCRIPT).catch(() => [])) as PersonListed[]) : [];
    return {
      url: page.url(),
      kind,
      status: res?.status() ?? 0,
      text: data.text,
      requests: [...requests],
      iframes: data.iframes.filter((s) => /^https?:/.test(s)),
      links: data.links.filter((l) => /^https?:/.test(l.url)),
      emails: extractEmails(data.html),
      people,
    };
  } finally {
    void page.close().catch(() => {});
  }
}

// ── Plain HTTP fallback ─────────────────────────────────────────────────────
const attr = (html: string, tag: string, name: string) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*\\b${name}\\s*=\\s*["']([^"']+)["']`, 'gi'))].map((m) => m[1]);
function absolute(base: string, href: string): string | null {
  try {
    return new URL(href, base).href;
  } catch {
    return null;
  }
}
/** Reads the same facts out of raw HTML. Scripts added by other scripts are not visible this way. */
export function captureFromHtml(html: string, url: string, kind: PageKind, status: number, domain: string): PageCapture {
  const abs = (list: string[]) => list.map((h) => absolute(url, h)).filter((u): u is string => !!u && /^https?:/.test(u));
  const text = html
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_TEXT);
  const links = [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ url: absolute(url, m[1]) ?? '', text: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) }))
    .filter((l) => /^https?:/.test(l.url))
    .slice(0, 600);
  return {
    url,
    kind,
    status,
    text,
    requests: abs([...attr(html, 'script', 'src'), ...attr(html, 'link', 'href'), ...attr(html, 'img', 'src')]).filter((u) => !sameSite(u, domain)),
    iframes: abs(attr(html, 'iframe', 'src')),
    links,
    emails: extractEmails(html),
    people: [],
  };
}
async function loadWithFetch(url: string, kind: PageKind, domain: string): Promise<PageCapture> {
  const res = await fetch(url, { headers: { 'User-Agent': RESEARCH.userAgent, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(RESEARCH.pageTimeoutMs) });
  const html = /html|text/i.test(res.headers.get('content-type') ?? 'html') ? (await res.text()).slice(0, 1_500_000) : '';
  return captureFromHtml(html, res.url || url, kind, res.status, domain);
}

/** Loads the site politely: robots.txt first, one page at a time, a pause between pages. */
export async function captureSite(website: string, opts: { onStep?: (label: string) => void; engine?: 'playwright' | 'fetch' } = {}): Promise<SiteCapture> {
  const domain = normalizeDomain(website);
  const origin = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).origin;
  const out: SiteCapture = { engine: opts.engine ?? 'playwright', origin, pages: [], externalCareers: [], openRoles: 0, errors: [] };

  let allowed: (path: string) => boolean = () => true;
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': RESEARCH.userAgent }, signal: AbortSignal.timeout(8000) });
    const txt = res.ok ? await res.text() : '';
    if (txt && !/<html/i.test(txt)) allowed = parseRobots(txt);
  } catch {
    /* no robots.txt: allowed */
  }

  let context: any = null;
  if (out.engine === 'playwright') {
    try {
      const browser = await getBrowser();
      context = await browser.newContext({ userAgent: RESEARCH.userAgent, viewport: { width: 1280, height: 900 }, locale: 'en-GB' });
    } catch (err) {
      out.engine = 'fetch';
      out.errors.push(`Browser could not start, read the HTML instead: ${(err as Error).message.split('\n')[0].slice(0, 160)}`);
    }
  }

  let loaded = 0;
  async function load(url: string, kind: PageKind): Promise<PageCapture | null> {
    if (loaded >= RESEARCH.maxPages) return null;
    let path = '/';
    try {
      path = new URL(url).pathname;
    } catch {
      return null;
    }
    if (!allowed(path)) {
      out.errors.push(`robots.txt asks robots not to read ${path}: skipped`);
      return null;
    }
    if (loaded > 0) await sleep(RESEARCH.webGapMs);
    loaded++;
    opts.onStep?.(`${kind} page`);
    try {
      const page = context ? await withTimeout(loadWithBrowser(context, url, kind, domain), RESEARCH.pageTimeoutMs + 30_000, 'Loading the page') : await loadWithFetch(url, kind, domain);
      if (page.status >= 400) {
        // An error page (403, 404, 5xx) is not the agency's content: never read findings out of it.
        out.errors.push(`${kind} page (${path}) answered with error ${page.status}`);
        return null;
      }
      out.pages.push(page);
      return page;
    } catch (err) {
      const message = (err as Error).message.split('\n')[0].slice(0, 160);
      // A page that never finishes loading in the browser can often still be read as plain HTML.
      if (context) {
        try {
          const page = await loadWithFetch(url, kind, domain);
          if (page.status < 400 && page.text.length > 200) {
            out.pages.push(page);
            out.errors.push(`${kind} page (${path}) did not finish loading in the browser; its HTML was read instead`);
            return page;
          }
        } catch {
          /* report the browser error below */
        }
      }
      out.errors.push(`${kind} page (${path}): ${message}`);
      return null;
    }
  }

  try {
    let home = await load(origin + '/', 'home');
    if (!home && allowed('/')) {
      // Some sites only answer properly on one of example.com / www.example.com.
      const u = new URL(origin);
      u.hostname = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
      loaded = 0;
      home = await load(u.origin + '/', 'home');
      if (home) out.errors.length = 0;
    }
    if (home) {
      const plan = planPages(home, domain);
      out.externalCareers = plan.externalCareers;
      for (const p of plan.pages) {
        const page = await load(p.url, p.kind);
        if (page && p.kind === 'careers') {
          const posts = jobPostLinks(page, domain);
          out.openRoles = posts.length;
          for (const post of posts.slice(0, RESEARCH.maxJobPosts)) await load(post, 'job');
        }
      }
    }
  } finally {
    if (context) await withTimeout(context.close(), 10_000, 'Closing the browser tab').catch(() => {});
  }
  return out;
}
