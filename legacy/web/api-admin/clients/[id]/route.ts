import { Client } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z
  .object({
    status: z.enum(['onboarding', 'active', 'paused', 'cancelled']),
    contactName: z.string().trim().max(120),
    adminNotes: z.string().max(20_000),
    walkthroughVideoUrl: z.union([z.literal(''), z.string().trim().url().max(500)]),
  })
  .partial();

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const patch = await body(req, schema);
  if (!Object.keys(patch).length) throw new ApiError(400, 'Nothing to update');
  const set: Record<string, unknown> = { ...patch };
  if (patch.status === 'cancelled') set.cancelledAt = new Date();
  else if (patch.status) set.cancelledAt = null;
  const res = await Client.updateOne({ _id: assertId(id) }, { $set: set });
  if (!res.matchedCount) throw new ApiError(404, 'Client not found');
  return { ok: true };
});
