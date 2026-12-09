// The search job (CLAUDE.md section 5, steps 1 and 2).
// Reuses a stored Google result for the same query when it is fresh, otherwise asks Google, saves the
// businesses, writes the results for this search and queues website checks up to the user's plan level.
import { prisma } from './db';
import { budgetAllows, cacheTtlDays, MAX_PAGES, PAGE_SIZE, searchPlacesPage, type PlaceResult } from './places';
import { enqueue } from './queue';
import { countLeads, msUntilTomorrow } from './usage';

const DAY_MS = 86_400_000;
/** A website check is reused for 30 days. */
export const ENRICH_TTL_MS = 30 * DAY_MS;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function saveBusiness(p: PlaceResult): Promise<string> {
  const data = {
    name: p.name,
    category: p.category,
    address: p.address,
    city: p.city,
    country: p.country,
    lat: p.lat,
    lng: p.lng,
    phone: p.phone,
    website: p.website,
    rating: p.rating,
    reviewCount: p.reviewCount,
    hours: p.hours ?? undefined,
    googleMapsUrl: p.googleMapsUrl,
    lastRefreshedAt: new Date(),
  };
  const row = await prisma.business.upsert({ where: { placeId: p.placeId }, create: { placeId: p.placeId, ...data }, update: data });
  // enrich.basic: the flags that come straight from the listing.
  await prisma.enrichment.upsert({
    where: { businessId: row.id },
    create: { businessId: row.id, hasWebsite: Boolean(p.website) },
    update: { hasWebsite: Boolean(p.website) },
  });
  return row.id;
}

/** Asks Google for enough pages to cover `needed` results and stores them under the cache key. */
async function fetchFromGoogle(cacheKey: string, textQuery: string, needed: number) {
  const ids: string[] = [];
  let token: string | null = null;
  let complete = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await searchPlacesPage(textQuery, token);
    for (const p of result.places) {
      const id = await saveBusiness(p);
      if (!ids.includes(id)) ids.push(id);
    }
    token = result.nextPageToken;
    if (!token) {
      complete = true;
      break;
    }
    if (ids.length >= needed) break;
    await sleep(1500); // Google's page tokens need a moment before they work
  }
  if (!token && !complete) complete = true;
  await prisma.placeQuery.upsert({
    where: { cacheKey },
    create: { cacheKey, businessIds: ids, complete },
    update: { businessIds: ids, complete, fetchedAt: new Date() },
  });
  return ids;
}

export type SearchOutcome =
  | { status: 'done'; results: number; fromCache: boolean; enrichQueued: number }
  | { status: 'deferred'; until: Date }
  | { status: 'skipped' };

export async function runSearch(searchId: string, now = new Date()): Promise<SearchOutcome> {
  const search = await prisma.search.findUnique({ where: { id: searchId } });
  if (!search || search.status === 'done') return { status: 'skipped' };
  await prisma.search.update({ where: { id: searchId }, data: { status: 'running' } });

  try {
    const needed = search.maxResults;
    const cached = await prisma.placeQuery.findUnique({ where: { cacheKey: search.cacheKey } });
    const fresh = cached && now.getTime() - cached.fetchedAt.getTime() < Math.min(7, cacheTtlDays()) * DAY_MS;
    const usable = fresh && (cached.complete || cached.businessIds.length >= needed);

    let ids: string[];
    if (usable) {
      ids = cached.businessIds;
    } else {
      // Cost guard: when today's budget cannot cover this search, it waits for tomorrow.
      const pages = Math.min(MAX_PAGES, Math.ceil(needed / PAGE_SIZE));
      if (!(await budgetAllows(pages, now))) {
        const until = new Date(now.getTime() + msUntilTomorrow(now) + 5 * 60_000);
        await prisma.search.update({
          where: { id: searchId },
          data: { status: 'queued', note: 'Today\'s search budget is used up. This search runs automatically tomorrow.' },
        });
        await enqueue('search.run', { searchId }, { runAt: until });
        return { status: 'deferred', until };
      }
      const textQuery = `${search.niche} in ${search.city}${search.country ? `, ${search.country}` : ''}`;
      ids = await fetchFromGoogle(search.cacheKey, textQuery, needed);
    }

    // Businesses that asked to be removed never appear.
    const businesses = await prisma.business.findMany({
      where: { id: { in: ids }, suppressed: false },
      include: { enrichment: true },
    });
    const byId = new Map(businesses.map((b) => [b.id, b]));
    const chosen = ids.filter((id) => byId.has(id)).slice(0, needed);

    await prisma.$transaction([
      prisma.searchResult.deleteMany({ where: { searchId } }),
      prisma.searchResult.createMany({ data: chosen.map((businessId, rank) => ({ searchId, businessId, rank })) }),
      prisma.search.update({
        where: { id: searchId },
        data: { status: 'done', resultCount: chosen.length, fromCache: Boolean(usable), note: null, error: null },
      }),
    ]);
    if (search.userId) await countLeads(search.userId, chosen.length, now);

    // Website checks, only up to the level of the plan that ran the search. Results are shared by everyone.
    let enrichQueued = 0;
    if (search.enrichLevel >= 1) {
      for (const id of chosen) {
        const b = byId.get(id)!;
        const e = b.enrichment;
        const stale = !e?.enrichedAt || now.getTime() - e.enrichedAt.getTime() > ENRICH_TTL_MS;
        if (b.website && (stale || (e?.enrichedLevel ?? 0) < search.enrichLevel)) {
          await enqueue('enrich.business', { businessId: id, level: search.enrichLevel }, { maxTries: 2 });
          enrichQueued++;
        }
      }
    }
    return { status: 'done', results: chosen.length, fromCache: Boolean(usable), enrichQueued };
  } catch (err) {
    await prisma.search.update({
      where: { id: searchId },
      data: { status: 'failed', error: 'The search could not be completed. Please try again.' },
    });
    throw err;
  }
}
