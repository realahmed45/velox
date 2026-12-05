import { OUTREACH_ENGINES, SCAN_CONFIG } from '../config/index';
import { Business, Campaign, Client, getSettings, Prospect, Scan, Suppression, type BusinessDoc } from '../models/index';
import { normalizeDomain, normalizeName } from '../scanner/match';
import { buildQueries } from '../scanner/queries';
import { collectAnswers, evaluate, targetOf } from '../scanner/run';
import { getSpendToday } from '../scanner/spend';
import { findEmails } from './crawler';
import { searchPlaces } from './places';

type Progress = (message: string) => void | Promise<void>;

/** Is this address (or its whole domain) on the never-email list? */
export async function isSuppressed(email: string): Promise<boolean> {
  const address = email.toLowerCase().trim();
  const domain = address.split('@')[1] ?? '';
  return !!(await Suppression.exists({ $or: [{ email: address }, ...(domain ? [{ domain }] : [])] }));
}

export async function suppress(email: string, reason: 'unsubscribe' | 'bounce' | 'manual' | 'client'): Promise<void> {
  const address = email.toLowerCase().trim();
  if (!address) return;
  await Suppression.updateOne({ email: address }, { $setOnInsert: { email: address, reason } }, { upsert: true });
}

/** Job leads.find — Places search + website email crawl for one campaign (Section 8.1 step 1). */
export async function findLeads(campaignId: string, progress?: Progress) {
  const campaign = await Campaign.findById(campaignId).lean();
  if (!campaign) throw new Error('Campaign not found');
  const settings = await getSettings();
  await progress?.(`Searching Google for ${campaign.niche} in ${campaign.city}…`);
  const places = await searchPlaces(campaign.niche, campaign.city, campaign.country ?? '', settings.placesMaxResults ?? 60);

  let created = 0;
  let existing = 0;
  let withEmail = 0;
  const handle = async (place: (typeof places)[number]) => {
    const domain = normalizeDomain(place.website);
    const dupe = await Business.findOne({
      $or: [{ googlePlaceId: place.placeId }, ...(domain ? [{ domain }] : [])],
    }).lean();
    if (dupe) {
      existing++;
      return;
    }
    const emails = place.website ? await findEmails(place.website).catch(() => []) : [];
    let business;
    try {
      business = await Business.create({
        name: place.name,
        normalizedName: normalizeName(place.name),
        domain,
        website: place.website,
        phone: place.phone,
        address: place.address,
        city: campaign.city,
        country: campaign.country,
        niche: campaign.niche,
        googlePlaceId: place.placeId,
        emails,
        rating: place.rating,
        reviewCount: place.reviewCount,
      });
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) {
        existing++; // same place saved by a parallel run
        return;
      }
      throw err;
    }
    const best = emails.find((e) => e.verifiedMx);
    if (best) withEmail++;
    await Prospect.create({ businessId: business._id, campaignId: campaign._id, email: best?.address ?? '', status: 'new' });
    created++;
  };
  // Crawl 5 websites at a time (each site is fetched politely: max 4 pages, robots.txt respected).
  const seenDomains = new Set<string>();
  const unique = places.filter((p) => {
    const d = normalizeDomain(p.website);
    if (!d) return true;
    if (seenDomains.has(d)) return false;
    seenDomains.add(d);
    return true;
  });
  for (let i = 0; i < unique.length; i += 5) {
    await progress?.(`Checking businesses ${i + 1}-${Math.min(i + 5, unique.length)} of ${unique.length}`);
    await Promise.all(unique.slice(i, i + 5).map(handle));
  }
  await Campaign.updateOne({ _id: campaign._id }, { $set: { lastFoundAt: new Date() } });
  return { found: places.length, created, existing, withEmail };
}

/**
 * Job scan.city — ONE city-level scan (2 queries × 3 engines), then every new prospect in the campaign
 * is matched against those cached answers (Sections 6.6 + 8.1 step 2).
 */
export async function scanCampaign(campaignId: string, progress?: Progress) {
  const campaign = await Campaign.findById(campaignId).lean();
  if (!campaign) throw new Error('Campaign not found');
  const prospects = await Prospect.find({ campaignId, status: 'new' }).lean();
  if (!prospects.length) return { scanned: 0, qualified: 0, skipped: 0, note: 'No new prospects to scan' };

  const spend = await getSpendToday();
  if (spend.capReached) {
    return { scanned: 0, qualified: 0, skipped: 0, note: `Daily scan spend cap reached ($${spend.scanUsd.toFixed(2)} of $${spend.capUsd})` };
  }

  const queries = await buildQueries(campaign.niche, campaign.city, SCAN_CONFIG.outreachQueries);
  await progress?.(`Asking AI tools about ${campaign.niche} in ${campaign.city}…`);
  const base = await collectAnswers(queries, OUTREACH_ENGINES, (done, total) => progress?.(`AI answers ${done}/${total}`));
  const okCount = base.filter((b) => !b.error).length;
  if (!okCount) throw new Error(`City scan failed on every engine: ${base[0]?.error ?? 'unknown error'}`);
  const cityCost = base.reduce((s, r) => s + r.costUsd, 0);

  const settings = await getSettings();
  const maxScore = settings.qualifyMaxScore ?? SCAN_CONFIG.qualifyMaxScore;
  const businesses = await Business.find({ _id: { $in: prospects.map((p) => p.businessId) } }).lean();
  const byId = new Map(businesses.map((b) => [String(b._id), b as BusinessDoc]));

  let qualified = 0;
  let skipped = 0;
  for (const [i, prospect] of prospects.entries()) {
    const business = byId.get(String(prospect.businessId));
    if (!business) continue;
    const ev = evaluate(targetOf(business), base);
    const scan = await Scan.create({
      businessId: business._id,
      type: 'outreach',
      queries,
      engines: OUTREACH_ENGINES,
      results: ev.results,
      score: ev.score,
      mentions: ev.mentions,
      total: ev.total,
      avgRank: ev.avgRank,
      competitors: ev.competitors,
      costUsd: i === 0 ? cityCost : 0, // the city scan is paid for once
      status: 'done',
    });
    await Business.updateOne({ _id: business._id }, { $set: { latestScore: ev.score, latestScanId: scan._id } });

    let skipReason = '';
    const email = prospect.email || business.emails?.find((e) => e.verifiedMx)?.address || '';
    if (ev.score > maxScore) skipReason = 'already visible';
    else if (!email) skipReason = 'no email';
    else if (await isSuppressed(email)) skipReason = 'suppressed';
    else if (await Client.exists({ $or: [{ email }, { businessId: business._id }] })) skipReason = 'existing client';

    await Prospect.updateOne(
      { _id: prospect._id },
      {
        $set: {
          email,
          status: skipReason ? 'skipped' : 'qualified',
          skipReason: skipReason || undefined,
          score: ev.score,
          mentions: ev.mentions,
          total: ev.total,
          exampleQuery: queries[0],
          topCompetitors: ev.competitors.slice(0, 3).map((c) => c.name),
          scanId: scan._id,
        },
      },
    );
    if (skipReason) skipped++;
    else qualified++;
  }
  await Campaign.updateOne({ _id: campaign._id }, { $set: { lastScannedAt: new Date() } });
  return { scanned: prospects.length, qualified, skipped, costUsd: Math.round(cityCost * 1000) / 1000 };
}
