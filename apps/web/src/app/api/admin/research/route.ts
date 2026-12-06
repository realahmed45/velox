import { Agency, Campaign } from '@velox/core/models';
import { queueNextSearch, queueResearch } from '@velox/core/research/autopilot';
import { placesAvailable } from '@velox/core/research/leads';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({ action: z.enum(['find', 'research']), campaignId: z.string().regex(/^[a-f0-9]{24}$/).optional(), count: z.number().int().min(1).max(100).optional() });

/** The Today page buttons: "Find agencies" (next city search) and "Research" (next agencies waiting). */
export const POST = route(async (req) => {
  await requireAdmin();
  const { action, campaignId, count } = await body(req, schema);
  if (action === 'find') {
    if (!placesAvailable()) throw new ApiError(400, 'Google Places key is missing (GOOGLE_PLACES_API_KEY). Add it, or import a CSV list on the Campaigns page.');
    if (!(await Campaign.exists(campaignId ? { _id: campaignId } : { status: 'active' }))) throw new ApiError(400, 'No active campaign. Start one on the Campaigns page first.');
    const search = await queueNextSearch(campaignId);
    if (!search) throw new ApiError(400, 'Every city of the active campaigns has been searched. Add cities or start a new campaign.');
    return { ok: true, message: `Searching ${search.query} in ${search.city}` };
  }
  const queued = await queueResearch(count ?? 10);
  if (!queued) {
    const waiting = await Agency.countDocuments({ status: 'new' });
    throw new ApiError(400, waiting ? 'The waiting agencies are already queued.' : 'No agencies are waiting. Find agencies or import a list first.');
  }
  return { ok: true, message: `Queued ${queued} agenc${queued === 1 ? 'y' : 'ies'} for research` };
});
