import { Lead } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const { status } = await body(req, z.object({ status: z.enum(['new', 'contacted', 'won', 'lost']) }));
  const res = await Lead.updateOne({ _id: assertId(id) }, { $set: { status } });
  if (!res.matchedCount) throw new ApiError(404, 'Lead not found');
  return { ok: true };
});
