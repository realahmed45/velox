// Turns a finished search into table rows for one plan. Locked columns never leave the server:
// their cells carry a placeholder, so blurring in the browser hides nothing real.
import type { Business, Enrichment } from '@prisma/client';
import { cheapestPlanWhere, COLUMN_LABELS, COLUMNS, getPlan, type Column, type Plan, type PlanId } from './config/plans';
import { prisma } from './db';

export interface LeadColumn {
  key: Column;
  label: string;
  locked: boolean;
  /** The cheapest plan that shows this column (only when locked). */
  unlockPlan: PlanId | null;
}

export interface LeadRow {
  id: string;
  cells: Record<Column, string>;
  /** Links for unlocked cells (website, WhatsApp, maps). */
  links: Partial<Record<Column, string>>;
  /** True while the website check for this row is still running. */
  checking: boolean;
}

export interface LeadFilters {
  minRating?: number;
  hasWebsite?: boolean;
  runsAds?: boolean;
  hasWhatsapp?: boolean;
  hasEmail?: boolean;
  sort?: Column;
  dir?: 'asc' | 'desc';
}

type Row = Business & { enrichment: Enrichment | null };
type Emails = Array<{ address: string; source?: string; confidence?: string }>;

const PLACEHOLDER: Partial<Record<Column, string>> = {
  phone: '+00 000 000 0000',
  website: 'www.hidden-site.com',
  address: '00 Hidden Street, City',
  email: 'hidden@business.com',
  whatsapp: '+00 000 000 0000',
  socialLinks: 'Facebook, Instagram',
  runsMetaAds: 'Yes',
  siteSpeed: '00/100',
  techStack: 'WordPress, Analytics',
  siteIssues: 'Hidden issue',
  whatsappButton: 'Yes',
  booking: 'Yes',
  emailVerified: 'Can receive mail',
};

const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? '' : v ? 'Yes' : 'No');
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]).join(', ') : '');
const emailsOf = (e: Enrichment | null) => ((e?.emails as Emails | null) ?? []).map((x) => x.address);

/** The real value of every column for one business, as display text. */
export function cellValues(b: Row): Record<Column, string> {
  const e = b.enrichment;
  const emails = emailsOf(e);
  const checks = (e?.emailChecks as Record<string, { mx: boolean; role: boolean }> | null) ?? {};
  const firstCheck = emails.length ? checks[emails[0]] : undefined;
  const social = (e?.socialLinks as Record<string, string> | null) ?? {};
  return {
    name: b.name,
    category: b.category ?? '',
    rating: b.rating === null ? '' : b.rating.toFixed(1),
    reviewCount: b.reviewCount === null ? '' : String(b.reviewCount),
    city: b.city ?? '',
    hasWebsite: b.website ? 'Yes' : 'No',
    phone: b.phone ?? '',
    website: b.website ?? '',
    address: b.address ?? '',
    email: emails.join(', '),
    whatsapp: e?.whatsappNumber ? `+${e.whatsappNumber}` : e?.hasWhatsappButton ? 'Button, no number' : e?.enrichedAt ? 'No' : '',
    socialLinks: Object.values(social).join(', '),
    runsMetaAds: yesNo(e?.runsMetaAds),
    siteSpeed: e?.siteSpeedScore === null || e?.siteSpeedScore === undefined ? '' : `${e.siteSpeedScore}/100`,
    techStack: list(e?.techStack),
    siteIssues: list(e?.siteIssues),
    whatsappButton: e?.enrichedAt && !e.siteError ? yesNo(Boolean(e.hasWhatsappButton || e.whatsappNumber)) : '',
    booking: e?.enrichedAt && !e.siteError ? yesNo(((e.widgets as string[] | null) ?? []).some((w) => w.includes('(booking)'))) : '',
    emailVerified: !firstCheck ? '' : !firstCheck.mx ? 'Domain cannot receive mail' : firstCheck.role ? 'Can receive mail (shared inbox)' : 'Can receive mail',
  };
}

function matches(b: Row, f: LeadFilters, plan: Plan): boolean {
  const e = b.enrichment;
  const can = (c: Column) => plan.columns.includes(c);
  if (f.minRating && (b.rating ?? 0) < f.minRating) return false;
  if (f.hasWebsite !== undefined && Boolean(b.website) !== f.hasWebsite) return false;
  // Filters on locked columns are ignored, so they cannot be used to guess hidden values.
  if (f.runsAds !== undefined && can('runsMetaAds') && Boolean(e?.runsMetaAds) !== f.runsAds) return false;
  if (f.hasWhatsapp !== undefined && can('whatsappButton') && Boolean(e?.whatsappNumber || e?.hasWhatsappButton) !== f.hasWhatsapp) return false;
  if (f.hasEmail !== undefined && can('email') && emailsOf(e).length > 0 !== f.hasEmail) return false;
  return true;
}

export function columnsFor(plan: Plan): LeadColumn[] {
  return COLUMNS.map((key) => {
    const locked = !plan.columns.includes(key);
    return {
      key,
      label: COLUMN_LABELS[key],
      locked,
      unlockPlan: locked ? (cheapestPlanWhere(plan, (p) => p.columns.includes(key))?.id ?? null) : null,
    };
  });
}

export async function getLeads(searchId: string, planId: PlanId, filters: LeadFilters = {}) {
  const plan = getPlan(planId);
  const search = await prisma.search.findUniqueOrThrow({ where: { id: searchId } });
  const results = await prisma.searchResult.findMany({
    where: { searchId, business: { suppressed: false } },
    orderBy: { rank: 'asc' },
    include: { business: { include: { enrichment: true } } },
  });
  let businesses = results.map((r) => r.business).filter((b) => matches(b, filters, plan));

  const sort = filters.sort && plan.columns.includes(filters.sort) ? filters.sort : null;
  if (sort) {
    const numeric = sort === 'rating' || sort === 'reviewCount' || sort === 'siteSpeed';
    const key = (b: Row) => (numeric ? parseFloat(cellValues(b)[sort]) || 0 : cellValues(b)[sort].toLowerCase());
    const sign = filters.dir === 'asc' ? 1 : -1;
    businesses = [...businesses].sort((a, b) => (key(a) < key(b) ? -sign : key(a) > key(b) ? sign : 0));
  }

  const columns = columnsFor(plan);
  const rows = buildRows(businesses, columns, search.enrichLevel);
  return { search, columns, rows, total: results.length, checking: rows.filter((r) => r.checking).length };
}

function buildRows(businesses: Row[], columns: LeadColumn[], enrichLevel: number): LeadRow[] {
  const locked = (key: Column) => columns.find((c) => c.key === key)!.locked;
  return businesses.map((b) => {
    const real = cellValues(b);
    const cells = {} as Record<Column, string>;
    for (const c of columns) cells[c.key] = c.locked ? (PLACEHOLDER[c.key] ?? 'Hidden') : real[c.key];
    const links: LeadRow['links'] = {};
    if (!locked('website') && b.website) links.website = b.website;
    if (!locked('whatsapp') && b.enrichment?.whatsappNumber) links.whatsapp = `https://wa.me/${b.enrichment.whatsappNumber}`;
    if (b.googleMapsUrl) links.name = b.googleMapsUrl;
    const checking = enrichLevel >= 1 && Boolean(b.website) && !b.enrichment?.enrichedAt;
    return { id: b.id, cells, links, checking };
  });
}

/** URL part for a stored query: "dentists|dubai|" → "dentists-in-dubai". */
export function slugForCacheKey(cacheKey: string): string {
  const [niche, city] = cacheKey.split('|');
  const part = (v: string) => v.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${part(niche)}-in-${part(city ?? '')}`;
}

/** Stored queries with enough results to make a public page (CLAUDE.md section 9). */
export async function publicQueries(limit = 2000) {
  const queries = await prisma.placeQuery.findMany({ orderBy: { fetchedAt: 'desc' }, take: limit });
  return queries
    .filter((q) => q.businessIds.length >= 10 && !q.cacheKey.split('|')[2])
    .map((q) => ({ slug: slugForCacheKey(q.cacheKey), cacheKey: q.cacheKey, niche: q.cacheKey.split('|')[0], city: q.cacheKey.split('|')[1], count: q.businessIds.length, fetchedAt: q.fetchedAt }));
}

/** The first rows of a stored query as a Free user would see them. For the public lead pages. */
export async function getPublicLeads(slug: string, limit = 10) {
  const query = (await publicQueries()).find((q) => q.slug === slug);
  if (!query) return null;
  const stored = await prisma.placeQuery.findUniqueOrThrow({ where: { cacheKey: query.cacheKey } });
  const ids = stored.businessIds.slice(0, limit * 2);
  const found = await prisma.business.findMany({ where: { id: { in: ids }, suppressed: false }, include: { enrichment: true } });
  const byId = new Map(found.map((b) => [b.id, b]));
  const businesses = ids.map((id) => byId.get(id)).filter((b): b is Row => Boolean(b)).slice(0, limit);
  const columns = columnsFor(getPlan('free'));
  return { ...query, columns, rows: buildRows(businesses, columns, 0) };
}

/** CSV text of the unlocked columns. `branding` replaces the VELOX source column on white-label exports. */
export function toCsv(columns: LeadColumn[], rows: LeadRow[], opts: { source?: string | null } = {}): string {
  const open = columns.filter((c) => !c.locked);
  const quote = (v: string) => {
    // Cells that start with = + - @ could run as formulas in a spreadsheet; a leading apostrophe stops that.
    const safe = /^[=+\-@\t\r]/.test(v) && !/^\+?[0-9 ()-]+$/.test(v) ? `'${v}` : v;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = [...open.map((c) => c.label), ...(opts.source ? ['Source'] : [])];
  const lines = rows.map((r) => [...open.map((c) => r.cells[c.key]), ...(opts.source ? [opts.source] : [])].map(quote).join(','));
  return [header.map(quote).join(','), ...lines].join('\r\n') + '\r\n';
}
