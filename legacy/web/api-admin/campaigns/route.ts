import { Campaign } from '@velox/core/models';
import { body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { campaignSchema } from './shared';

export const POST = route(async (req) => {
  await requireAdmin();
  const input = await body(req, campaignSchema);
  const campaign = await Campaign.create(input);
  return { ok: true, id: String(campaign._id) };
});
