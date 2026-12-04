import { requireEnv } from '../env';
import { fetchJson, withRetry } from '../scanner/http';

export interface PlaceResult {
  placeId: string;
  name: string;
  address: string;
  website: string;
  phone: string;
  rating?: number;
  reviewCount?: number;
}

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.websiteUri',
  'places.internationalPhoneNumber',
  'places.nationalPhoneNumber',
  'places.rating',
  'places.userRatingCount',
  'places.businessStatus',
  'nextPageToken',
].join(',');

/** Google Places API (New) Text Search: "{niche} in {city}", paginated (20 per page, 60 max). */
export async function searchPlaces(niche: string, city: string, country: string, max = 60): Promise<PlaceResult[]> {
  const key = requireEnv('GOOGLE_PLACES_API_KEY');
  const textQuery = `${niche} in ${city}${country ? `, ${country}` : ''}`;
  const out: PlaceResult[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 3 && out.length < max; page++) {
    const data = await withRetry(() =>
      fetchJson(
        'https://places.googleapis.com/v1/places:searchText',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK },
          body: JSON.stringify({ textQuery, pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
        },
        20_000,
      ),
    );
    for (const p of data?.places ?? []) {
      if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') continue;
      out.push({
        placeId: p.id,
        name: p.displayName?.text ?? '',
        address: p.formattedAddress ?? '',
        website: p.websiteUri ?? '',
        phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? '',
        rating: p.rating,
        reviewCount: p.userRatingCount,
      });
    }
    pageToken = data?.nextPageToken;
    if (!pageToken) break;
    await new Promise((r) => setTimeout(r, 1500)); // page tokens need a moment to become valid
  }
  return out.filter((p) => p.placeId && p.name).slice(0, max);
}
