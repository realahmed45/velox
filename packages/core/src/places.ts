// Google Places API (New), Text Search. One request returns up to 20 places; a query has at most 3 pages (60).
// Every request is counted in PlacesSpend so the daily cost guard (MAX_DAILY_PLACES_SPEND_USD) can stop new ones.
import { prisma } from './db';
import { requireEnv } from './env';
import { dayKey } from './usage';

export interface PlaceResult {
  placeId: string;
  name: string;
  category: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  hours: string[] | null;
  googleMapsUrl: string | null;
}

export const PAGE_SIZE = 20;
export const MAX_PAGES = 3;

export const placesMock = () => process.env.PLACES_MOCK === '1';
export const placesConfigured = () => placesMock() || Boolean(process.env.GOOGLE_PLACES_API_KEY);

/** Estimated price of one Text Search request with contact fields. Check your Google price list and adjust. */
export const costPerRequestUsd = () => Number(process.env.PLACES_COST_PER_REQUEST_USD ?? 0.035);
export const maxDailySpendUsd = () => Number(process.env.MAX_DAILY_PLACES_SPEND_USD ?? 5);
/** How long a stored Google result may be reused (days). */
export const cacheTtlDays = () => Number(process.env.PLACES_CACHE_TTL_DAYS ?? 7);

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.primaryTypeDisplayName',
  'places.formattedAddress',
  'places.addressComponents',
  'places.location',
  'places.websiteUri',
  'places.internationalPhoneNumber',
  'places.nationalPhoneNumber',
  'places.rating',
  'places.userRatingCount',
  'places.businessStatus',
  'places.googleMapsUri',
  'places.regularOpeningHours.weekdayDescriptions',
  'nextPageToken',
].join(',');

export async function spendToday(now = new Date()): Promise<{ requests: number; usd: number }> {
  const row = await prisma.placesSpend.findUnique({ where: { day: dayKey(now) } });
  return { requests: row?.requests ?? 0, usd: row?.usd ?? 0 };
}

/** True when `requests` more Google requests still fit in today's budget. */
export async function budgetAllows(requests: number, now = new Date()): Promise<boolean> {
  const { usd } = await spendToday(now);
  return usd + requests * costPerRequestUsd() <= maxDailySpendUsd() + 1e-9;
}

async function recordRequest(now = new Date()) {
  const usd = costPerRequestUsd();
  await prisma.placesSpend.upsert({
    where: { day: dayKey(now) },
    create: { day: dayKey(now), requests: 1, usd },
    update: { requests: { increment: 1 }, usd: { increment: usd } },
  });
}

type RawPlace = Record<string, any>;

function component(p: RawPlace, type: string): string | null {
  const c = (p.addressComponents ?? []).find((a: RawPlace) => (a.types ?? []).includes(type));
  return c?.longText ?? null;
}

function toResult(p: RawPlace): PlaceResult {
  return {
    placeId: p.id,
    name: p.displayName?.text ?? '',
    category: p.primaryTypeDisplayName?.text ?? null,
    address: p.formattedAddress ?? null,
    city: component(p, 'locality') ?? component(p, 'postal_town') ?? component(p, 'administrative_area_level_1'),
    country: component(p, 'country'),
    lat: p.location?.latitude ?? null,
    lng: p.location?.longitude ?? null,
    phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    rating: p.rating ?? null,
    reviewCount: p.userRatingCount ?? null,
    hours: p.regularOpeningHours?.weekdayDescriptions ?? null,
    googleMapsUrl: p.googleMapsUri ?? null,
  };
}

export interface PlacesPage {
  places: PlaceResult[];
  nextPageToken: string | null;
}

/** One page of results for "dentists in Dubai". Costs one request. */
export async function searchPlacesPage(textQuery: string, pageToken?: string | null): Promise<PlacesPage> {
  if (placesMock()) {
    await recordRequest();
    return mockPage(textQuery, pageToken);
  }
  const key = requireEnv('GOOGLE_PLACES_API_KEY');
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK },
    body: JSON.stringify({ textQuery, pageSize: PAGE_SIZE, ...(pageToken ? { pageToken } : {}) }),
    signal: AbortSignal.timeout(20_000),
  });
  await recordRequest();
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`Google Places answered ${res.status}: ${detail}`);
  }
  const data = (await res.json()) as { places?: RawPlace[]; nextPageToken?: string };
  const places = (data.places ?? [])
    .filter((p) => !p.businessStatus || p.businessStatus === 'OPERATIONAL')
    .map(toResult)
    .filter((p) => p.placeId && p.name);
  return { places, nextPageToken: data.nextPageToken ?? null };
}

// ── Test mode (PLACES_MOCK=1): made-up businesses, no Google call, same paging as the real API ────────────
const MOCK_TOTAL = 45;

function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function mockPage(textQuery: string, pageToken?: string | null): PlacesPage {
  const start = pageToken ? Number(pageToken) : 0;
  const seed = hash(textQuery.toLowerCase());
  const [niche, city = 'Testville'] = textQuery.split(/ in /i);
  const siteBase = process.env.MOCK_SITE_BASE; // a local server with sample websites, used by the tests
  const places: PlaceResult[] = [];
  for (let n = start; n < Math.min(start + PAGE_SIZE, MOCK_TOTAL); n++) {
    const hasSite = n % 10 < 7;
    places.push({
      placeId: `mock_${seed.toString(36)}_${n}`,
      name: `${niche.trim()} ${['Centre', 'Studio', 'House', 'Point', 'Hub'][n % 5]} ${n + 1}`,
      category: niche.trim(),
      address: `${n + 1} Sample Street, ${city.trim()}`,
      city: city.split(',')[0].trim(),
      country: 'Testland',
      lat: 25 + n / 100,
      lng: 55 + n / 100,
      phone: `+000 555 ${String(1000 + n)}`,
      website: hasSite ? (siteBase ? `${siteBase}/site/${n}` : `https://mock-${seed.toString(36)}-${n}.invalid`) : null,
      rating: n % 9 === 0 ? null : Math.round((3 + ((seed + n * 7) % 20) / 10) * 10) / 10,
      reviewCount: n % 9 === 0 ? null : (seed + n * 13) % 400,
      hours: null,
      googleMapsUrl: `https://maps.google.com/?cid=mock${n}`,
    });
  }
  const next = start + PAGE_SIZE;
  return { places, nextPageToken: next < MOCK_TOTAL ? String(next) : null };
}
