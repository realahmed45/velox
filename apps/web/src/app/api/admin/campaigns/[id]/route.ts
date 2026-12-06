import { Campaign } from '@velox/core/models';
import { nextSearch } from '@velox/core/research/leads';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z.object({ status: z.enum(['active', 'paused']).optional(), addCities: z.array(z.string().min(1).max(60)).max(40).optional() }).strict();

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const patch = await body(req, schema);
  const campaign = await Campaign.findById(assertId(id));
  if (!campaign) throw new ApiError(404, 'Not found');
  if (patch.addCities?.length) campaign.cities = [...new Set([...campaign.cities, ...patch.addCities.map((c) => c.trim()).filter(Boolean)])];
  if (patch.status) campaign.status = patch.status;
  // A finished campaign that gets new cities goes back to work.
  if (campaign.status === 'done' && nextSearch(campaign)) campaign.status = 'active';
  if (campaign.status === 'active' && !nextSearch(campaign)) campaign.status = 'done';
  await campaign.save();
  return { ok: true };
});
