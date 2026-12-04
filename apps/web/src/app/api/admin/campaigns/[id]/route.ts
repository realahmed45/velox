import { Campaign } from '@velox/core/models';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';
import { campaignPatchSchema } from '../shared';

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const patch = await body(req, campaignPatchSchema);
  const res = await Campaign.updateOne({ _id: assertId(id) }, { $set: patch });
  if (!res.matchedCount) throw new ApiError(404, 'Campaign not found');
  return { ok: true };
});
