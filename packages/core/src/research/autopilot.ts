// Autopilot: keeps the whole pipeline moving without anyone pressing a button
// (find, research, draft, queue). Sending, follow-ups and the inbox run on their own timers in the worker.
// Every few minutes it (1) queues research for agencies that are waiting, up to the daily limit, and
// (2) when the waiting list is nearly empty, runs the next city search of an active campaign.
import { RESEARCH } from '../config/index';
import { adminTimezone } from '../env';
import { Agency, Campaign, getSettings, Job, Prospect } from '../models/index';
import { zonedParts } from '../outreach/time';
import { enqueue } from '../queue';
import { nextSearch, placesAvailable } from './leads';

/** Midnight today in the admin's time zone, as a UTC date. */
function startOfDay(now = new Date()): Date {
  const p = zonedParts(now, adminTimezone());
  return new Date(now.getTime() - ((p.hour * 60 + p.minute) * 60 + now.getUTCSeconds()) * 1000);
}

export async function researchBudget(now = new Date()): Promise<{ limit: number; usedToday: number; left: number }> {
  const settings = await getSettings();
  const limit = settings.researchPerDay ?? RESEARCH.researchPerDay;
  const usedToday = await Job.countDocuments({ type: 'research.agency', createdAt: { $gte: startOfDay(now) } });
  return { limit, usedToday, left: Math.max(0, limit - usedToday) };
}

/** Queues research jobs for agencies that are waiting. Returns how many were queued. */
export async function queueResearch(max: number, filter: Record<string, unknown> = {}): Promise<number> {
  if (max <= 0) return 0;
  const busy = await Job.find({ type: 'research.agency', status: { $in: ['pending', 'running'] } }).select('payload').lean();
  const busyIds = busy.map((j) => String(j.payload?.agencyId));
  const waiting = await Agency.find({ status: 'new', domain: { $gt: '' }, _id: { $nin: busyIds }, ...filter }).sort({ createdAt: 1 }).limit(max).select('_id').lean();
  for (const a of waiting) await enqueue('research.agency', { agencyId: String(a._id) }, { unique: true, maxAttempts: 2 });
  return waiting.length;
}

/** Queues an email draft for qualified prospects that have none yet. Returns how many were queued. */
export async function queueDrafts(max: number): Promise<number> {
  if (max <= 0) return 0;
  const busy = await Job.find({ type: 'writer.draft', status: { $in: ['pending', 'running'] } }).select('payload').lean();
  const busyIds = busy.map((j) => String(j.payload?.prospectId));
  // A draft that failed is retried by hand (the agency page shows why), not in a loop.
  const waiting = await Prospect.find({ status: 'qualified', draftError: { $in: ['', null] }, _id: { $nin: busyIds } }).sort({ createdAt: 1 }).limit(max).select('_id').lean();
  for (const p of waiting) await enqueue('writer.draft', { prospectId: String(p._id) }, { unique: true, maxAttempts: 2 });
  return waiting.length;
}

/** Queues the next Places search of the oldest active campaign that still has cities left. */
export async function queueNextSearch(campaignId?: string): Promise<{ campaign: string; city: string; query: string } | null> {
  const campaigns = await Campaign.find(campaignId ? { _id: campaignId } : { status: 'active' }).sort({ createdAt: 1 }).lean();
  for (const c of campaigns) {
    const search = nextSearch(c);
    if (!search) {
      await Campaign.updateOne({ _id: c._id }, { $set: { status: 'done' } });
      continue;
    }
    await enqueue('leads.find', { campaignId: String(c._id), ...search }, { unique: true, maxAttempts: 1 });
    return { campaign: c.name, ...search };
  }
  return null;
}

export async function autopilotTick(now = new Date()): Promise<Record<string, unknown>> {
  const settings = await getSettings();
  if (!settings.autopilot) return { autopilot: 'off' };

  const budget = await researchBudget(now);
  // A few at a time, so a mistake in the rules never burns the whole day's limit in one go.
  const queued = await queueResearch(Math.min(budget.left, 10));

  let search: Awaited<ReturnType<typeof queueNextSearch>> = null;
  let searchNote = '';
  const waiting = await Agency.countDocuments({ status: 'new', domain: { $gt: '' } });
  if (waiting < 10) {
    const searchesToday = await Job.countDocuments({ type: 'leads.find', createdAt: { $gte: startOfDay(now) } });
    const limit = settings.placesSearchesPerDay ?? RESEARCH.placesSearchesPerDay;
    if (!placesAvailable()) searchNote = 'Google Places key missing: import a CSV list or add the key';
    else if (searchesToday >= limit) searchNote = `daily limit of ${limit} city searches reached`;
    else {
      search = await queueNextSearch();
      if (!search) searchNote = 'no active campaign with cities left to search';
    }
  }
  // Email side: write drafts for newly qualified agencies, and put approved drafts in the send queue.
  const drafts = await queueDrafts(10);
  const approved = await Prospect.countDocuments({ status: 'approved' });
  if (approved) await enqueue('outreach.queue', {}, { unique: true, maxAttempts: 1 });
  return { autopilot: 'on', draftsQueued: drafts, approvedQueued: approved, researchQueued: queued, researchLeftToday: budget.left - queued, waiting, search: search ? `${search.query} in ${search.city}` : searchNote || 'not needed yet' };
}
