// Step 1 of the pipeline: getting agencies into the system.
// Two sources only (briefing 2.2): Google Places text search, and lists Ahmed pastes in as CSV.
// Clutch, LinkedIn and similar sites are never scraped.
import { parseCsv } from '../data/csv';
import { normalizeDomain } from '../domain';
import { env } from '../env';
import { Agency, Campaign, getSettings, type CampaignDoc } from '../models/index';
import { searchPlaces } from '../outreach/places';
import { findMarket, marketByCode, timezoneFor } from './markets';

/** Listings whose "website" is a social profile or a directory are not a company website. */
const NOT_A_WEBSITE = /(^|\.)(facebook|instagram|linkedin|twitter|x|youtube|tiktok|linktr|yell|google|business\.site|wixsite|clutch|sortlist|designrush|yelp)\.(com|co|ee|co\.uk)$/i;

export const placesAvailable = () => !!env('GOOGLE_PLACES_API_KEY');

/** The next (city, query) pair of a campaign that has not been searched yet. */
export function nextSearch(campaign: Pick<CampaignDoc, 'cities' | 'queries' | 'searches'>): { city: string; query: string } | null {
  for (const city of campaign.cities) {
    for (const query of campaign.queries) {
      if (!campaign.searches.some((s) => s.city === city && s.query === query && !s.error)) return { city, query };
    }
  }
  return null;
}

export interface FindResult {
  city: string;
  query: string;
  found: number;
  added: number;
  duplicates: number;
  noWebsite: number;
}

/** Runs one Places search for a campaign and saves the new agencies (one per domain). */
export async function findAgencies(campaignId: string, only?: { city: string; query: string }): Promise<FindResult> {
  const campaign = await Campaign.findById(campaignId).lean();
  if (!campaign) throw new Error('Campaign not found');
  const market = marketByCode(campaign.country);
  if (!market) throw new Error(`Unknown country "${campaign.country}"`);
  const search = only ?? nextSearch(campaign);
  if (!search) {
    await Campaign.updateOne({ _id: campaign._id }, { $set: { status: 'done' } });
    throw new Error('Every city of this campaign has already been searched. Add cities or start a new campaign.');
  }
  if (!placesAvailable()) throw new Error('Google Places key is missing (GOOGLE_PLACES_API_KEY). Add it, or import a list of agencies as CSV on the Campaigns page.');

  const settings = await getSettings();
  const result: FindResult = { ...search, found: 0, added: 0, duplicates: 0, noWebsite: 0 };
  try {
    const places = await searchPlaces(search.query, search.city, market.searchName, settings.placesMaxResults ?? 60);
    result.found = places.length;
    for (const p of places) {
      const domain = normalizeDomain(p.website);
      if (!domain || NOT_A_WEBSITE.test(domain)) {
        result.noWebsite++;
        continue;
      }
      const exists = await Agency.exists({ $or: [{ domain }, { googlePlaceId: p.placeId }] });
      if (exists) {
        result.duplicates++;
        continue;
      }
      await Agency.create({
        name: p.name,
        domain,
        website: p.website,
        address: p.address,
        city: search.city,
        country: market.code,
        timezone: timezoneFor(market.code, search.city),
        phone: p.phone,
        googlePlaceId: p.placeId,
        rating: p.rating,
        reviewCount: p.reviewCount,
        source: 'places',
        campaignId: campaign._id,
      });
      result.added++;
    }
    await Campaign.updateOne({ _id: campaign._id }, { $push: { searches: { ...search, at: new Date(), found: result.found, added: result.added } } });
  } catch (err) {
    await Campaign.updateOne({ _id: campaign._id }, { $push: { searches: { ...search, at: new Date(), found: 0, added: 0, error: (err as Error).message.slice(0, 200) } } });
    throw err;
  }
  const after = await Campaign.findById(campaignId).lean();
  if (after && !nextSearch(after)) await Campaign.updateOne({ _id: campaign._id }, { $set: { status: 'done' } });
  return result;
}

export interface AgencyImportReport {
  rows: number;
  added: number;
  duplicates: number;
  problems: string[];
  columnsUsed: Record<string, string>;
}

const COLUMNS: Record<string, RegExp[]> = {
  name: [/^(name|agency|company|company[_ ]name|agency[_ ]name)$/i, /name|agency|company/i],
  website: [/^(website|url|domain|site|web)$/i, /website|url|domain/i],
  city: [/^(city|town|location)$/i, /city|location/i],
  country: [/^country$/i, /country/i],
  sizeBand: [/^(size|employees|headcount|staff|team[_ ]size|size[_ ]band)$/i, /employee|size|staff|headcount/i],
  notes: [/^notes?$/i, /note|comment|source/i],
};

/** Imports a pasted or uploaded list of agencies. Needs a website column; one agency per domain. */
export async function importAgenciesCsv(csvText: string, defaults: { country?: string; city?: string; campaignId?: string } = {}): Promise<AgencyImportReport> {
  const rows = parseCsv(csvText);
  const report: AgencyImportReport = { rows: rows.length, added: 0, duplicates: 0, problems: [], columnsUsed: {} };
  if (!rows.length) {
    report.problems.push('The file has no data rows. The first line must be the column names.');
    return report;
  }
  const headers = Object.keys(rows[0]);
  for (const [field, patterns] of Object.entries(COLUMNS)) {
    for (const p of patterns) {
      const hit = headers.find((h) => p.test(h) && !Object.values(report.columnsUsed).includes(h));
      if (hit) {
        report.columnsUsed[field] = hit;
        break;
      }
    }
  }
  if (!report.columnsUsed.website) {
    report.problems.push(`No website column found. Columns in the file: ${headers.join(', ')}`);
    return report;
  }
  const get = (row: Record<string, string>, field: string) => (report.columnsUsed[field] ? (row[report.columnsUsed[field]] ?? '').trim() : '');
  for (const [i, row] of rows.entries()) {
    const website = get(row, 'website');
    const domain = normalizeDomain(website);
    if (!domain || NOT_A_WEBSITE.test(domain)) {
      report.problems.push(`Row ${i + 2}: "${website || '(empty)'}" is not a company website, skipped.`);
      continue;
    }
    if (await Agency.exists({ domain })) {
      report.duplicates++;
      continue;
    }
    const market = findMarket(get(row, 'country')) ?? findMarket(defaults.country ?? '');
    const city = get(row, 'city') || defaults.city || '';
    await Agency.create({
      name: get(row, 'name') || domain,
      domain,
      website: /^https?:\/\//i.test(website) ? website : `https://${domain}`,
      city,
      country: market?.code ?? '',
      timezone: market ? timezoneFor(market.code, city) : '',
      source: 'csv',
      sizeBand: get(row, 'sizeBand'),
      notes: get(row, 'notes'),
      ...(defaults.campaignId ? { campaignId: defaults.campaignId } : {}),
    });
    report.added++;
  }
  return report;
}
